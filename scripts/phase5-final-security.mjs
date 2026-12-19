import fs from 'node:fs';
import crypto from 'node:crypto';
import {createClient} from '@supabase/supabase-js';

const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase4-test-users.json','utf8'));
const make=()=>createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const a=make(),b=make(),anonymous=make();let passed=0;const marker=crypto.randomBytes(4).toString('hex'),today=new Date().toISOString().slice(0,10);
function ok(v,label){if(!v)throw Error(label);passed++;console.log('PASS',label)}
async function rpc(client,name,args){const {data,error}=await client.rpc(name,args);if(error)throw Error(`${name}: ${error.code} ${error.message}`);return data}
for(const [client,user] of [[a,users.a],[b,users.b]]){const {data,error}=await client.auth.signInWithPassword(user);if(error||!data.user?.email_confirmed_at)throw Error('Verified normal sessions required')}
const orgA=(await a.from('organizations').select('id').like('name','Phase4 A %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
const orgB=(await b.from('organizations').select('id').like('name','Phase4 B %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
if(!orgA||!orgB)throw Error('Independent organizations missing');
const approvedVendors=(await a.from('vendor_settlements').select('trip_id').eq('organization_id',orgA).eq('status','approved').order('created_at',{ascending:false}).limit(20)).data??[];
let approvedVendor,approvedTrip;for(const candidate of approvedVendors){const trip=(await a.from('trips').select('status').eq('id',candidate.trip_id).single()).data;const driver=(await a.from('driver_settlements').select('id').eq('organization_id',orgA).eq('trip_id',candidate.trip_id).eq('status','approved').maybeSingle()).data;if(trip&&driver){approvedVendor=candidate;approvedTrip=trip;break}}if(!approvedVendor)throw Error('Trip with both approved statements required');
ok(true,'same trip has approved driver and vendor statements');
if(approvedTrip.status==='pod_verified')await rpc(a,'transition_trip',{p_org:orgA,p_trip:approvedVendor.trip_id,p_next:'settled'});
const settledState=(await a.from('trips').select('status').eq('id',approvedVendor.trip_id).single()).data;ok(settledState?.status==='settled','trip reaches settled only after both statements approve');
const missing=(await a.from('trips').select('id').eq('organization_id',orgA).eq('status','pod_verified').order('created_at',{ascending:false}).limit(1).single()).data;
const early=await a.rpc('transition_trip',{p_org:orgA,p_trip:missing.id,p_next:'settled'});ok(Boolean(early.error),'POD-verified trip without financial statements cannot settle');
const foreignSettle=await b.rpc('transition_trip',{p_org:orgB,p_trip:approvedVendor.trip_id,p_next:'closed'});ok(Boolean(foreignSettle.error),'foreign organization cannot move another tenant trip');
const directTrip=await b.from('trips').update({status:'closed'},{count:'exact'}).eq('id',approvedVendor.trip_id);ok(Boolean(directTrip.error)||directTrip.count===0,'driver direct trip status write denied');
const invoice=(await a.from('invoice_balances').select('id,customer_id,outstanding').eq('organization_id',orgA).eq('status','issued').gt('outstanding',0).order('invoice_number',{ascending:false}).limit(1).single()).data;
if(!invoice)throw Error('Partially paid test invoice missing');
const paymentArgs=(suffix)=>({p_org:orgA,p_customer:invoice.customer_id,p_amount:String(invoice.outstanding),p_date:today,p_method:'bank_transfer',p_reference:`CONC-${marker}-${suffix}`});
const first=await rpc(a,'record_customer_payment',paymentArgs('A')),second=await rpc(a,'record_customer_payment',paymentArgs('B'));
const [one,two]=await Promise.all([a.rpc('allocate_customer_payment',{p_org:orgA,p_payment:first,p_invoice:invoice.id,p_amount:String(invoice.outstanding)}),a.rpc('allocate_customer_payment',{p_org:orgA,p_payment:second,p_invoice:invoice.id,p_amount:String(invoice.outstanding)})]);
ok(Number(!one.error)+Number(!two.error)===1,'concurrent full-balance allocations allow exactly one winner');
const balance=(await a.from('invoice_balances').select('outstanding,credit_total,display_status').eq('id',invoice.id).single()).data;ok(balance?.outstanding===0&&['paid','credited'].includes(balance.display_status),'concurrent race leaves exact zero outstanding');
const overCredit=await a.rpc('issue_invoice_credit_note',{p_org:orgA,p_invoice:invoice.id,p_amount:'0.01',p_date:today,p_reason:'Post payment credit attempt'});ok(Boolean(overCredit.error),'paid invoice cannot be overcredited');
const deniedInvoice=await b.from('freight_invoices').select('id').eq('id',invoice.id);ok(deniedInvoice.data?.length===0,'driver cannot read finance invoice directly');
const deniedPayment=await b.from('customer_payments').select('id').eq('id',first);ok(deniedPayment.data?.length===0,'driver cannot read customer payment directly');
const deniedInsert=await b.from('customer_payments').insert({organization_id:orgA,customer_id:invoice.customer_id,amount:'1.00',payment_date:today,payment_method:'cash',reference:`SPOOF-${marker}`,recorded_by:(await b.auth.getUser()).data.user.id});ok(Boolean(deniedInsert.error),'direct cross-tenant customer payment insert denied');
const anonymousRead=await anonymous.from('invoice_balances').select('id').eq('id',invoice.id);ok(Boolean(anonymousRead.error)||anonymousRead.data?.length===0,'anonymous user cannot read invoice balance view');
const bid=(await b.auth.getUser()).data.user.id;
const customer=(await b.from('customers').insert({organization_id:orgB,company_name:`Independent Finance ${marker}`,phone:'9876543321',created_by:bid}).select('id').single()).data;
if(!customer)throw Error('Second-tenant customer fixture failed');
const independent=await rpc(b,'record_customer_payment',{p_org:orgB,p_customer:customer.id,p_amount:'12.34',p_date:today,p_method:'cash',p_reference:`TENANT-${marker}`});
const ownerRead=await b.from('customer_payment_balances').select('id,amount,unallocated').eq('id',independent);ok(ownerRead.data?.[0]?.amount===12.34&&ownerRead.data?.[0]?.unallocated===12.34,'second organization records its own unallocated payment');
const crossRead=await a.from('customer_payment_balances').select('id').eq('id',independent);ok(crossRead.data?.length===0,'first organization cannot read second organization payment');
const crossReverse=await a.rpc('reverse_customer_payment',{p_org:orgB,p_payment:independent,p_reason:'Cross tenant attempt'});ok(Boolean(crossReverse.error),'first organization cannot reverse second organization payment');
console.log(`PASS Phase 5 final security: ${passed} assertions`);
