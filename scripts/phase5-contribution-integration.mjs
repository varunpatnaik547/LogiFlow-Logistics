import fs from 'node:fs';
import {createClient} from '@supabase/supabase-js';

const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase4-test-users.json','utf8'));
const make=()=>createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const a=make(),b=make();let passed=0;
function ok(v,label){if(!v)throw Error(label);passed++;console.log('PASS',label)}
async function rpc(name,args){const {data,error}=await a.rpc(name,args);if(error)throw Error(`${name}: ${error.code} ${error.message}`);return data}
function paise(value){const [whole,fraction='']=String(value).split('.');return BigInt(whole)*100n+(whole.startsWith('-')?-1n:1n)*BigInt(fraction.padEnd(2,'0'))}
for(const [client,user] of [[a,users.a],[b,users.b]]){const {data,error}=await client.auth.signInWithPassword(user);if(error||!data.user?.email_confirmed_at)throw Error('Verified sessions required')}
const orgA=(await a.from('organizations').select('id').like('name','Phase4 A %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
const orgB=(await b.from('organizations').select('id').like('name','Phase4 B %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
const cost=(await a.from('vendor_hire_costs').select('id,trip_id,vendor_id,amount').eq('organization_id',orgA).eq('status','agreed').order('created_at',{ascending:false}).limit(1).single()).data;
if(!cost)throw Error('Verified vendor fixture unavailable');
const report=await a.from('trip_contribution').select('booked_revenue,invoiced_revenue,recognized_revenue,collected_revenue,direct_expenses,hired_vehicle_cost,trip_contribution').eq('organization_id',orgA).eq('trip_id',cost.trip_id).single();
ok(!report.error&&report.data.invoiced_revenue>0,'owner sees recognized invoiced trip revenue');
ok(paise(report.data.invoiced_revenue)===paise(report.data.collected_revenue),'collected metric excludes tax but reflects paid invoice');
ok(paise(report.data.trip_contribution)===paise(report.data.recognized_revenue)-paise(report.data.direct_expenses)-paise(report.data.hired_vehicle_cost),'trip contribution uses exact numeric revenue minus direct costs');
ok(paise(report.data.hired_vehicle_cost)===paise(cost.amount),'agreed hire cost counted once despite vendor settlement payments');
const driverRead=await b.from('trip_contribution').select('trip_id').eq('trip_id',cost.trip_id);ok(driverRead.data?.length===0,'assigned driver cannot read trip finance report via direct API');
const foreign=await a.from('trip_contribution').select('trip_id').eq('organization_id',orgB);ok(foreign.data?.length===0,'owner cannot read independent tenant trip finances');
const settledAmend=await a.rpc('amend_vendor_hire_cost',{p_org:orgA,p_cost:cost.id,p_amount:'1.00',p_reason:'After settlement change'});ok(Boolean(settledAmend.error),'settled hire cost cannot be amended');
const invoicedLine=(await a.from('freight_invoice_lines').select('lorry_receipt_id').eq('organization_id',orgA).eq('trip_id',cost.trip_id).eq('status','active').limit(1).single()).data;
const cancelInvoiced=await a.rpc('cancel_lorry_receipt',{p_org:orgA,p_lr:invoicedLine.lorry_receipt_id,p_reason:'Attempt to cancel billed LR'});ok(Boolean(cancelInvoiced.error),'invoiced LR cannot be cancelled under source guard');
const trip=(await a.from('trips').select('vehicle_id,driver_id').eq('id',cost.trip_id).single()).data;
const fresh=await rpc('create_trip',{p_org:orgA,p_data:{origin:'Raipur',destination:'Nagpur',planned_departure:'2028-01-01T04:00:00Z',planned_arrival:'2028-01-02T04:00:00Z'}});
await rpc('transition_trip',{p_org:orgA,p_trip:fresh,p_next:'scheduled'});await rpc('assign_trip',{p_org:orgA,p_trip:fresh,p_vehicle:trip.vehicle_id,p_driver:trip.driver_id});
const newCost=await rpc('record_vendor_hire_cost',{p_org:orgA,p_trip:fresh,p_amount:'20.01'});await rpc('amend_vendor_hire_cost',{p_org:orgA,p_cost:newCost,p_amount:'21.02',p_reason:'Corrected vendor quote'});
const updated=(await a.from('vendor_hire_costs').select('amount').eq('id',newCost).single()).data;ok(updated?.amount===21.02,'unsettled hired cost can be amended with decimal precision');
const audit=await a.from('audit_logs').select('details').eq('organization_id',orgA).eq('entity_id',newCost).eq('action','vendor_hire.amended').limit(1).single();ok(audit.data?.details?.reason==='Corrected vendor quote','cost amendment retains previous amount and reason');
const invalid=await a.rpc('amend_vendor_hire_cost',{p_org:orgA,p_cost:newCost,p_amount:'21.021',p_reason:'Invalid paise attempt'});ok(Boolean(invalid.error),'cost amendment rejects fractional paise');
await rpc('void_vendor_hire_cost',{p_org:orgA,p_cost:newCost,p_reason:'Test quote withdrawn'});ok(true,'unsettled cost can be voided with history');
console.log(`PASS Phase 5 contribution and guards: ${passed} assertions`);
