import fs from 'node:fs';
import crypto from 'node:crypto';
import {createClient} from '@supabase/supabase-js';

const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase4-test-users.json','utf8'));
const make=()=>createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const a=make(),b=make();let passed=0;const marker=crypto.randomBytes(4).toString('hex'),today=new Date().toISOString().slice(0,10);
function ok(v,label){if(!v)throw Error(label);passed++;console.log('PASS',label)}
async function rpc(client,name,args){const {data,error}=await client.rpc(name,args);if(error)throw Error(`${name}: ${error.code} ${error.message}`);return data}
for(const [client,user] of [[a,users.a],[b,users.b]]){const {data,error}=await client.auth.signInWithPassword(user);if(error||!data.user?.email_confirmed_at)throw Error('Verified sessions required')}
const orgsA=await a.from('organizations').select('id,name').like('name','Phase4 A %').order('created_at',{ascending:false}).limit(20);
const orgA=orgsA.data?.find(Boolean)?.id;if(!orgA)throw Error('Phase 4 test organization missing');
const orgsB=await b.from('organizations').select('id,name').like('name','Phase4 B %').order('created_at',{ascending:false}).limit(20);
const orgB=orgsB.data?.find(Boolean)?.id;if(!orgB)throw Error('Phase 4 independent organization missing');
const trips=await a.from('trips').select('id,driver_id,vehicle_id').eq('organization_id',orgA).eq('status','pod_verified');
const candidate=trips.data?.find(Boolean);if(!candidate)throw Error('POD-verified test trip missing');
const own={trip:candidate.id};const driver=candidate.driver_id,vehicle=candidate.vehicle_id;
const allocations=await a.from('trip_bookings').select('booking_id').eq('organization_id',orgA).eq('trip_id',own.trip).eq('status','active').limit(1);own.booking=allocations.data?.[0]?.booking_id;if(!own.booking)throw Error('Trip booking missing');
const expenseRows=await a.from('trip_expenses').select('id,status,amount,payment_method').eq('organization_id',orgA).eq('trip_id',own.trip);
ok(!expenseRows.error&&expenseRows.data.some(e=>e.status==='approved'&&e.payment_method!=='company_account'),'POD-verified trip has approved driver-paid expense');
for(const e of expenseRows.data.filter(e=>['submitted','under_review'].includes(e.status)))await rpc(a,'review_trip_expense',{p_org:orgA,p_expense:e.id,p_next:'approved'});
const foreignOpen=await b.rpc('open_driver_settlement',{p_org:orgB,p_trip:own.trip});ok(Boolean(foreignOpen.error),'foreign organization cannot open settlement for another tenant trip');
const settlement=await rpc(a,'open_driver_settlement',{p_org:orgA,p_trip:own.trip});
const snapshot=await a.from('driver_settlement_balances').select('opening_balance,eligible_expenses,advances,remaining,status').eq('id',settlement).single();
ok(!snapshot.error&&snapshot.data.status==='draft'&&snapshot.data.opening_balance>0,'statement snapshots approved expense and advance balance');
const driverRead=await b.from('driver_settlement_balances').select('id').eq('id',settlement);ok(driverRead.data?.length===1,'assigned driver can read own statement');
const directWrite=await b.from('driver_settlements').update({eligible_expenses:9999},{count:'exact'}).eq('id',settlement);ok(Boolean(directWrite.error)||directWrite.count===0,'driver direct statement update denied');
const early=await a.rpc('approve_driver_settlement',{p_org:orgA,p_settlement:settlement});ok(Boolean(early.error),'unbalanced statement cannot be approved');
const excess=await a.rpc('record_driver_settlement_transfer',{p_org:orgA,p_settlement:settlement,p_direction:'reimbursement',p_amount:'1000000.00',p_date:today,p_method:'upi',p_reference:`EX-${marker}`});ok(Boolean(excess.error),'transfer above balance denied');
const wrong=await a.rpc('record_driver_settlement_transfer',{p_org:orgA,p_settlement:settlement,p_direction:'repayment',p_amount:'0.01',p_date:today,p_method:'upi',p_reference:`WR-${marker}`});ok(Boolean(wrong.error),'wrong transfer direction denied');
const first=await rpc(a,'record_driver_settlement_transfer',{p_org:orgA,p_settlement:settlement,p_direction:'reimbursement',p_amount:'0.01',p_date:today,p_method:'upi',p_reference:`PART-${marker}`});
const partial=await a.from('driver_settlement_balances').select('transferred,remaining').eq('id',settlement).single();ok(partial.data?.transferred===0.01&&partial.data.remaining>0,'partial reimbursement reduces remaining balance');
await rpc(a,'reverse_driver_settlement_transfer',{p_org:orgA,p_transfer:first,p_reason:'Wrong reference entered'});
const reversed=await a.from('driver_settlement_transfers').select('status,reversal_reason').eq('id',first).single();ok(reversed.data?.status==='reversed'&&reversed.data.reversal_reason==='Wrong reference entered','transfer reversal retained as history');
const afterReverse=await a.from('driver_settlement_balances').select('remaining').eq('id',settlement).single();ok(afterReverse.data?.remaining===snapshot.data.opening_balance,'reversal restores exact balance');
await rpc(a,'record_driver_settlement_transfer',{p_org:orgA,p_settlement:settlement,p_direction:'reimbursement',p_amount:String(afterReverse.data.remaining),p_date:today,p_method:'bank_transfer',p_reference:`FULL-${marker}`});
await rpc(a,'approve_driver_settlement',{p_org:orgA,p_settlement:settlement});const approved=await a.from('driver_settlement_balances').select('status,remaining').eq('id',settlement).single();ok(approved.data?.status==='approved'&&approved.data.remaining===0,'fully paid statement approved');
const lateAdvance=await a.rpc('record_driver_advance',{p_org:orgA,p_trip:own.trip,p_amount:'1.00',p_date:today,p_method:'cash',p_reference:`LATE-${marker}`});ok(Boolean(lateAdvance.error),'late advance cannot alter approved statement');
const lateTransfer=await a.rpc('record_driver_settlement_transfer',{p_org:orgA,p_settlement:settlement,p_direction:'reimbursement',p_amount:'0.01',p_date:today,p_method:'cash',p_reference:`LATE-T-${marker}`});ok(Boolean(lateTransfer.error),'approved statement rejects further transfers');

// A second real cargo trip with a verified POD and no driver-paid expense produces a repayment balance.
const bookingRecord=await a.from('bookings').select('customer_id').eq('id',own.booking).single();if(bookingRecord.error)throw bookingRecord.error;
const booking=await rpc(a,'create_booking',{p_org:orgA,p_customer:bookingRecord.data.customer_id,p_data:{consignor:'Finance Sender',consignee:'Finance Receiver',pickup_address:'Raipur finance warehouse',delivery_address:'Nagpur finance warehouse',booking_date:today,material_description:'Test cargo',quantity:'1',quantity_unit:'package',weight_kg:'100',freight_method:'fixed',freight_rate:'25.00',additional_charges:'0',payment_terms:'To pay'}});
await rpc(a,'confirm_booking',{p_org:orgA,p_booking:booking});
const trip=await rpc(a,'create_trip',{p_org:orgA,p_data:{origin:'Raipur',destination:'Nagpur',planned_departure:'2027-08-01T04:00:00Z',planned_arrival:'2027-08-02T04:00:00Z'}});
await rpc(a,'transition_trip',{p_org:orgA,p_trip:trip,p_next:'scheduled'});await rpc(a,'assign_trip',{p_org:orgA,p_trip:trip,p_vehicle:vehicle,p_driver:driver});
const allocation=await rpc(a,'allocate_booking',{p_org:orgA,p_trip:trip,p_booking:booking,p_quantity:'1'});await rpc(a,'transition_trip',{p_org:orgA,p_trip:trip,p_next:'loading'});
for(const status of ['dispatched','in_transit','arrived','unloading','delivered'])await rpc(b,'driver_transition_trip',{p_org:orgA,p_trip:trip,p_next:status});
const pod=crypto.randomUUID(),path=`${orgA}/${trip}/${pod}/signed.png`;
const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Vx8AAAAASUVORK5CYII=','base64'));
const upload=await b.storage.from('driver-evidence').upload(path,png,{contentType:'image/png'});if(upload.error)throw upload.error;
await rpc(b,'submit_driver_pod',{p_org:orgA,p_trip:trip,p_pod:pod,p_allocation:allocation,p_data:{receiver_name:'Finance Receiver',receiver_acknowledged:true,delivery_date:today,delivered_quantity:'1',damaged_quantity:'0',missing_quantity:'0',image_path:path,mime_type:'image/png',size_bytes:png.length}});
await rpc(a,'review_driver_pod',{p_org:orgA,p_pod:pod,p_approve:true});await rpc(a,'transition_trip',{p_org:orgA,p_trip:trip,p_next:'pod_verified'});
await rpc(a,'record_driver_advance',{p_org:orgA,p_trip:trip,p_amount:'10.01',p_date:today,p_method:'upi',p_reference:`REP-${marker}`});
const repayment=await rpc(a,'open_driver_settlement',{p_org:orgA,p_trip:trip});const negative=await a.from('driver_settlement_balances').select('opening_balance,remaining').eq('id',repayment).single();ok(negative.data?.opening_balance===-10.01&&negative.data.remaining===10.01,'advance above expenses yields company receivable');
const deniedDirection=await a.rpc('record_driver_settlement_transfer',{p_org:orgA,p_settlement:repayment,p_direction:'reimbursement',p_amount:'10.01',p_date:today,p_method:'cash',p_reference:`BADDIR-${marker}`});ok(Boolean(deniedDirection.error),'negative balance rejects reimbursement');
await rpc(a,'record_driver_settlement_transfer',{p_org:orgA,p_settlement:repayment,p_direction:'repayment',p_amount:'10.01',p_date:today,p_method:'cash',p_reference:`PAID-${marker}`});await rpc(a,'approve_driver_settlement',{p_org:orgA,p_settlement:repayment});ok(true,'repayment completes negative driver settlement');
const foreignOrgRead=await a.from('driver_settlements').select('id').eq('organization_id',orgB);ok(foreignOrgRead.data?.length===0,'owner cannot read independent tenant settlement records');
console.log(`PASS Phase 5 driver settlements: ${passed} assertions`);
