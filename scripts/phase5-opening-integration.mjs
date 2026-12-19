import fs from 'node:fs';
import crypto from 'node:crypto';
import {createClient} from '@supabase/supabase-js';

const vars=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase4-test-users.json','utf8'));
const make=()=>createClient(vars.NEXT_PUBLIC_SUPABASE_URL,vars.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const a=make(),b=make();let passed=0;const marker=crypto.randomBytes(4).toString('hex');
function ok(value,label){if(!value)throw Error(label);passed++;console.log('PASS',label)}
async function rpc(client,name,args){const {data,error}=await client.rpc(name,args);if(error)throw Error(`${name}: ${error.code} ${error.message}`);return data}
for(const [client,user] of [[a,users.a],[b,users.b]]){const {data,error}=await client.auth.signInWithPassword(user);if(error||!data.user?.email_confirmed_at)throw Error('Two verified user sessions required')}
const aid=(await a.auth.getUser()).data.user.id,bid=(await b.auth.getUser()).data.user.id;
const orgA=await rpc(a,'create_organization',{p_name:`Phase5 finance A ${marker}`,p_phone:'9876543210',p_city:'Raipur',p_state:'Chhattisgarh'});
const orgB=await rpc(b,'create_organization',{p_name:`Phase5 finance B ${marker}`,p_phone:'9876543211',p_city:'Bhilai',p_state:'Chhattisgarh'});
async function insert(client,table,org,user,data){const {data:row,error}=await client.from(table).insert({organization_id:org,created_by:user,...data}).select('id').single();if(error)throw error;return row.id}
const driver=await insert(a,'drivers',orgA,aid,{full_name:'Finance Test Driver',phone:'9876543212',licence_number:`FIN${marker}`});
const vehicle=await insert(a,'vehicles',orgA,aid,{registration_number:`CG06F${marker}`,vehicle_type:'Truck',ownership_type:'owned',payload_capacity:2,capacity_unit:'tonne'});
const trip=await rpc(a,'create_trip',{p_org:orgA,p_data:{origin:'Raipur',destination:'Nagpur',planned_departure:'2027-03-01T04:00:00Z',planned_arrival:'2027-03-02T04:00:00Z'}});
await rpc(a,'transition_trip',{p_org:orgA,p_trip:trip,p_next:'scheduled'});await rpc(a,'assign_trip',{p_org:orgA,p_trip:trip,p_vehicle:vehicle,p_driver:driver});
const date=new Date().toISOString().slice(0,10),reference=`ADV-${marker}`;
const denied=await b.rpc('record_driver_advance',{p_org:orgA,p_trip:trip,p_amount:'100.01',p_date:date,p_method:'upi',p_reference:'BAD-'+marker});ok(Boolean(denied.error),'foreign owner cannot record advance');
const invalid=await a.rpc('record_driver_advance',{p_org:orgA,p_trip:trip,p_amount:'100.001',p_date:date,p_method:'upi',p_reference:'PREC-'+marker});ok(Boolean(invalid.error),'fractional paise rejected');
const advance=await rpc(a,'record_driver_advance',{p_org:orgA,p_trip:trip,p_amount:'100.01',p_date:date,p_method:'upi',p_reference:reference});ok(Boolean(advance),'owner records precise advance');
const row=await a.from('driver_advances').select('amount,status,reference').eq('id',advance).single();ok(row.data?.amount===100.01&&row.data.status==='recorded','owner reads recorded advance');
const foreignRead=await b.from('driver_advances').select('id').eq('id',advance);ok(!foreignRead.error&&foreignRead.data.length===0,'independent tenant cannot read advance');
for(const method of ['insert','update','delete']){const q=method==='insert'?b.from('driver_advances').insert({id:crypto.randomUUID(),organization_id:orgA,trip_id:trip,driver_id:driver,amount:'1.00',payment_date:date,payment_method:'cash',reference:'BAD-'+marker,recorded_by:bid}):method==='update'?b.from('driver_advances').update({amount:'2.00'},{count:'exact'}).eq('id',advance):b.from('driver_advances').delete({count:'exact'}).eq('id',advance);const result=await q;ok(Boolean(result.error)||result.count===0,`direct cross-tenant advance ${method} denied`)}
const duplicate=await a.rpc('record_driver_advance',{p_org:orgA,p_trip:trip,p_amount:'100.01',p_date:date,p_method:'upi',p_reference:reference});ok(Boolean(duplicate.error),'duplicate payment reference rejected');
const foreignReverse=await b.rpc('reverse_driver_advance',{p_org:orgA,p_advance:advance,p_reason:'Wrong transaction'});ok(Boolean(foreignReverse.error),'foreign owner cannot reverse advance');
await rpc(a,'reverse_driver_advance',{p_org:orgA,p_advance:advance,p_reason:'Test reversal'});const reversed=await a.from('driver_advances').select('status,reversal_reason').eq('id',advance).single();ok(reversed.data?.status==='reversed'&&reversed.data.reversal_reason==='Test reversal','reversal retains reason');
const again=await a.rpc('reverse_driver_advance',{p_org:orgA,p_advance:advance,p_reason:'Repeat reversal'});ok(Boolean(again.error),'advance cannot reverse twice');
const fixture=JSON.parse(fs.readFileSync('/tmp/logiflow-phase4-fixture.json','utf8'));
const expenseRow=await a.from('trip_expenses').select('id,status').eq('organization_id',fixture.orgA).eq('trip_id',fixture.own.trip).eq('status','submitted').limit(1).single();
if(!expenseRow.error){const expense=expenseRow.data.id;const foreignReview=await b.rpc('review_trip_expense',{p_org:fixture.orgB,p_expense:expense,p_next:'approved'});ok(Boolean(foreignReview.error),'foreign organization cannot review expense');await rpc(a,'review_trip_expense',{p_org:fixture.orgA,p_expense:expense,p_next:'under_review'});await rpc(a,'review_trip_expense',{p_org:fixture.orgA,p_expense:expense,p_next:'approved'});const history=await a.from('trip_expense_reviews').select('from_status,to_status').eq('organization_id',fixture.orgA).eq('expense_id',expense).order('created_at');ok(history.data?.length===2&&history.data[1].to_status==='approved','expense approval history retained');const repeat=await a.rpc('review_trip_expense',{p_org:fixture.orgA,p_expense:expense,p_next:'approved'});ok(Boolean(repeat.error),'approved expense is immutable');}
const invite=await rpc(a,'invite_member',{p_organization_id:orgA,p_email:users.b.email,p_role:'accountant'});await rpc(b,'accept_invitation',{p_token:invite});const accountantAdvance=await rpc(b,'record_driver_advance',{p_org:orgA,p_trip:trip,p_amount:'0.99',p_date:date,p_method:'cash',p_reference:`ACC-${marker}`});ok(Boolean(accountantAdvance),'invited accountant can record advance');
const wrongOrg=await a.from('driver_advances').select('id').eq('organization_id',orgB);ok(wrongOrg.data?.length===0,'owner cannot read other independent organization');
console.log(`PASS Phase 5 opening integration: ${passed} assertions`);
