import fs from 'node:fs';
import crypto from 'node:crypto';
import {createClient} from '@supabase/supabase-js';

const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase4-test-users.json','utf8'));
const make=()=>createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const a=make(),b=make();let passed=0;const marker=crypto.randomBytes(4).toString('hex'),today=new Date().toISOString().slice(0,10);
function ok(v,label){if(!v)throw Error(label);passed++;console.log('PASS',label)}
async function rpc(client,name,args){const {data,error}=await client.rpc(name,args);if(error)throw Error(`${name}: ${error.code} ${error.message}`);return data}
for(const [client,user] of [[a,users.a],[b,users.b]]){const {data,error}=await client.auth.signInWithPassword(user);if(error||!data.user?.email_confirmed_at)throw Error('Verified user sessions required')}
const aid=(await a.auth.getUser()).data.user.id;
const orgA=(await a.from('organizations').select('id').like('name','Phase4 A %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
const orgB=(await b.from('organizations').select('id').like('name','Phase4 B %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
if(!orgA||!orgB)throw Error('Development test organizations missing');
const driver=(await a.from('drivers').select('id').eq('organization_id',orgA).eq('auth_user_id',(await b.auth.getUser()).data.user.id).single()).data?.id;
const source=(await a.from('bookings').select('customer_id').eq('organization_id',orgA).limit(1).single()).data?.customer_id;
if(!driver||!source)throw Error('Linked driver or customer missing');
async function insert(table,data){const {data:row,error}=await a.from(table).insert({organization_id:orgA,created_by:aid,...data}).select('id').single();if(error)throw error;return row.id}
const vendor=await insert('transport_vendors',{name:`Vendor Finance ${marker}`,phone:'9876543221',payment_terms_days:15});
const vehicle=await insert('vehicles',{registration_number:`CG09H${marker}`,vehicle_type:'Truck',ownership_type:'hired',vendor_id:vendor,payload_capacity:'2',capacity_unit:'tonne'});
const booking=await rpc(a,'create_booking',{p_org:orgA,p_customer:source,p_data:{consignor:'Vendor Test Sender',consignee:'Vendor Test Receiver',pickup_address:'Raipur hire warehouse',delivery_address:'Nagpur hire warehouse',booking_date:today,material_description:'Test cargo',quantity:'1',quantity_unit:'package',weight_kg:'100',freight_method:'fixed',freight_rate:'200.00',additional_charges:'0'}});
await rpc(a,'confirm_booking',{p_org:orgA,p_booking:booking});
const trip=await rpc(a,'create_trip',{p_org:orgA,p_data:{origin:'Raipur',destination:'Nagpur',planned_departure:'2027-11-01T04:00:00Z',planned_arrival:'2027-11-02T04:00:00Z'}});
await rpc(a,'transition_trip',{p_org:orgA,p_trip:trip,p_next:'scheduled'});await rpc(a,'assign_trip',{p_org:orgA,p_trip:trip,p_vehicle:vehicle,p_driver:driver});
const allocation=await rpc(a,'allocate_booking',{p_org:orgA,p_trip:trip,p_booking:booking,p_quantity:'1'});await rpc(a,'transition_trip',{p_org:orgA,p_trip:trip,p_next:'loading'});
const foreign=await b.rpc('record_vendor_hire_cost',{p_org:orgB,p_trip:trip,p_amount:'150.25'});ok(Boolean(foreign.error),'foreign organization cannot price another tenant hired trip');
const driverForbidden=await b.rpc('record_vendor_hire_cost',{p_org:orgA,p_trip:trip,p_amount:'150.25'});ok(Boolean(driverForbidden.error),'driver cannot record vendor hire cost');
const precise=await a.rpc('record_vendor_hire_cost',{p_org:orgA,p_trip:trip,p_amount:'150.251'});ok(Boolean(precise.error),'fractional paise hire cost rejected');
const cost=await rpc(a,'record_vendor_hire_cost',{p_org:orgA,p_trip:trip,p_amount:'150.25',p_notes:'Agreed hired truck cost'});
const stored=await a.from('vendor_hire_costs').select('amount,vendor_id,status').eq('id',cost).single();ok(stored.data?.amount===150.25&&stored.data.vendor_id===vendor&&stored.data.status==='agreed','vendor agreement linked to exact hired vendor');
const driverRead=await b.from('vendor_hire_costs').select('id').eq('id',cost);ok(driverRead.data?.length===0,'driver cannot read vendor cost via direct API');
const duplicate=await a.rpc('record_vendor_hire_cost',{p_org:orgA,p_trip:trip,p_amount:'150.25'});ok(Boolean(duplicate.error),'trip cannot acquire duplicate hire cost');
const early=await a.rpc('open_vendor_settlement',{p_org:orgA,p_cost:cost});ok(Boolean(early.error),'vendor settlement requires verified POD');
const directUpdate=await b.from('vendor_hire_costs').update({amount:'1.00'},{count:'exact'}).eq('id',cost);ok(Boolean(directUpdate.error)||directUpdate.count===0,'driver cannot directly edit hire cost');
for(const status of ['dispatched','in_transit','arrived','unloading','delivered'])await rpc(b,'driver_transition_trip',{p_org:orgA,p_trip:trip,p_next:status});
const pod=crypto.randomUUID(),path=`${orgA}/${trip}/${pod}/signed.png`,png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Vx8AAAAASUVORK5CYII=','base64'));
const upload=await b.storage.from('driver-evidence').upload(path,png,{contentType:'image/png'});if(upload.error)throw upload.error;
await rpc(b,'submit_driver_pod',{p_org:orgA,p_trip:trip,p_pod:pod,p_allocation:allocation,p_data:{receiver_name:'Vendor Test Receiver',receiver_acknowledged:true,delivery_date:today,delivered_quantity:'1',damaged_quantity:'0',missing_quantity:'0',image_path:path,mime_type:'image/png',size_bytes:png.length}});
await rpc(a,'review_driver_pod',{p_org:orgA,p_pod:pod,p_approve:true});await rpc(a,'transition_trip',{p_org:orgA,p_trip:trip,p_next:'pod_verified'});
const settlement=await rpc(a,'open_vendor_settlement',{p_org:orgA,p_cost:cost});const balance=await a.from('vendor_settlement_balances').select('agreed_cost,paid,remaining,status').eq('id',settlement).single();ok(balance.data?.agreed_cost===150.25&&balance.data.remaining===150.25,'vendor balance snapshots agreed hire cost');
const noDriverRead=await b.from('vendor_settlements').select('id').eq('id',settlement);ok(noDriverRead.data?.length===0,'driver cannot read vendor settlement through direct API');
const foreignPay=await b.rpc('record_vendor_settlement_payment',{p_org:orgB,p_settlement:settlement,p_amount:'1.00',p_date:today,p_method:'cash',p_reference:`BAD-${marker}`});ok(Boolean(foreignPay.error),'foreign organization cannot pay another tenant settlement');
const premature=await a.rpc('approve_vendor_settlement',{p_org:orgA,p_settlement:settlement});ok(Boolean(premature.error),'unpaid vendor settlement cannot approve');
const over=await a.rpc('record_vendor_settlement_payment',{p_org:orgA,p_settlement:settlement,p_amount:'150.26',p_date:today,p_method:'cash',p_reference:`OVER-${marker}`});ok(Boolean(over.error),'vendor payment above balance rejected');
const payment=await rpc(a,'record_vendor_settlement_payment',{p_org:orgA,p_settlement:settlement,p_amount:'0.25',p_date:today,p_method:'upi',p_reference:`PART-${marker}`});
const partial=await a.from('vendor_settlement_balances').select('paid,remaining').eq('id',settlement).single();ok(partial.data?.paid===0.25&&partial.data.remaining===150,'partial payment reduces outstanding exactly');
await rpc(a,'reverse_vendor_settlement_payment',{p_org:orgA,p_payment:payment,p_reason:'Incorrect account used'});const reversed=await a.from('vendor_settlement_payments').select('status,reversal_reason').eq('id',payment).single();ok(reversed.data?.status==='reversed'&&Boolean(reversed.data.reversal_reason),'vendor payment reversal history retained');
await rpc(a,'record_vendor_settlement_payment',{p_org:orgA,p_settlement:settlement,p_amount:'150.25',p_date:today,p_method:'bank_transfer',p_reference:`FULL-${marker}`});await rpc(a,'approve_vendor_settlement',{p_org:orgA,p_settlement:settlement});
const approved=await a.from('vendor_settlement_balances').select('status,remaining').eq('id',settlement).single();ok(approved.data?.status==='approved'&&approved.data.remaining===0,'fully paid vendor settlement approved');
const lateVoid=await a.rpc('void_vendor_hire_cost',{p_org:orgA,p_cost:cost,p_reason:'Late change request'});ok(Boolean(lateVoid.error),'settled hire cost cannot be voided');
const latePay=await a.rpc('record_vendor_settlement_payment',{p_org:orgA,p_settlement:settlement,p_amount:'0.01',p_date:today,p_method:'cash',p_reference:`LATE-${marker}`});ok(Boolean(latePay.error),'approved vendor settlement rejects later payment');
const directDelete=await b.from('vendor_settlement_payments').delete({count:'exact'}).eq('settlement_id',settlement);ok(Boolean(directDelete.error)||directDelete.count===0,'driver cannot delete vendor payment records');
console.log(`PASS Phase 5 vendor settlement: ${passed} assertions`);
