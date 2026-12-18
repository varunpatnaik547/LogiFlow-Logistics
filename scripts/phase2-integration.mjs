import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const config = Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const accounts = JSON.parse(fs.readFileSync('/tmp/logiflow-phase1-test-users.json','utf8'));
const make = () => createClient(config.NEXT_PUBLIC_SUPABASE_URL,config.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const a=make(), b=make();
for(const [client,account] of [[a,accounts.a],[b,accounts.b]]) { const {error}=await client.auth.signInWithPassword({email:account.email,password:account.password}); if(error) throw error; }
const userA=(await a.auth.getUser()).data.user.id, userB=(await b.auth.getUser()).data.user.id;
const orgA=accounts.a.organizationId, orgB=accounts.b.organizationId;
if(!orgA || !orgB || orgA===orgB) throw new Error('Independent organizations required');
function ok(condition,label) {if(!condition) throw new Error(label); console.log('PASS',label);}
async function create(client,table,org,user,data){const {data:row,error}=await client.from(table).insert({organization_id:org,created_by:user,...data}).select('*').single(); if(error) throw new Error(`${table} create: ${error.code} ${error.message}`); return row;}
async function verify(table,row,org,update){
 const own=await a.from(table).select('id').eq('id',row.id).single(); ok(own.data?.id===row.id,`${table} owner read`);
 const crossRead=await b.from(table).select('id').eq('id',row.id); ok(!crossRead.error && crossRead.data.length===0,`${table} cross read denied`);
 const newId=crypto.randomUUID();
 const crossPayload={...row,id:newId,organization_id:org,created_by:userB};
 const unique=crypto.randomBytes(4).toString('hex');
 if(table==='customers')crossPayload.company_name=`Cross Customer ${unique}`;
 if(table==='transport_vendors')crossPayload.name=`Cross Vendor ${unique}`;
 if(table==='drivers'){crossPayload.full_name=`Cross Driver ${unique}`;crossPayload.licence_number=`CROSS${unique}`;crossPayload.employee_id=null;}
 if(table==='vehicles')crossPayload.registration_number=`CROSS${unique}`;
 if(table==='branches')crossPayload.name=`Cross Branch ${unique}`;
 if(table==='master_documents'){crossPayload.original_name='cross.pdf';crossPayload.storage_path=`${org}/${newId}/cross.pdf`;}
 const crossInsert=await b.from(table).insert(crossPayload);
 ok(crossInsert.error?.code==='42501',`${table} cross insert denied by RLS`);
 const crossUpdate=await b.from(table).update(update).eq('id',row.id).select('id'); ok(!crossUpdate.error && crossUpdate.data.length===0,`${table} cross update denied`);
 const crossDelete=await b.from(table).delete().eq('id',row.id).select('id'); ok(!crossDelete.error && crossDelete.data.length===0,`${table} cross delete denied`);
 const ownUpdate=await a.from(table).update(update).eq('id',row.id).select('id').single(); ok(!ownUpdate.error && ownUpdate.data?.id===row.id,`${table} owner update`);
}
const suffix=crypto.randomBytes(4).toString('hex');
const vendorA=await create(a,'transport_vendors',orgA,userA,{name:`Phase2 Vendor ${suffix}`,phone:'9876543210'});
const vendorB=await create(b,'transport_vendors',orgB,userB,{name:`Phase2 Vendor B ${suffix}`,phone:'9876543211'});
await verify('transport_vendors',vendorA,orgA,{phone:'9876543212'});
const customerA=await create(a,'customers',orgA,userA,{company_name:`Phase2 Customer ${suffix}`,phone:'9876543210'});
await verify('customers',customerA,orgA,{phone:'9876543212'});
const invalidCustomer=await a.from('customers').insert({organization_id:orgA,created_by:userA,company_name:'X',phone:'x'});ok(Boolean(invalidCustomer.error),'customer DB validation rejects invalid input');
const spoofedCreator=await a.from('customers').insert({organization_id:orgA,created_by:userB,company_name:`Spoofed Creator ${suffix}`,phone:'9876543210'});ok(Boolean(spoofedCreator.error),'creator spoofing denied');
const movedCustomer=await a.from('customers').update({organization_id:orgB}).eq('id',customerA.id);ok(Boolean(movedCustomer.error),'tenant identity update denied');
const addressA=await create(a,'customer_addresses',orgA,userA,{customer_id:customerA.id,label:'Warehouse',address:'123 Test Road',city:'Raipur',state:'Chhattisgarh'});
await verify('customer_addresses',addressA,orgA,{label:'Main warehouse'});
const driverA=await create(a,'drivers',orgA,userA,{full_name:`Phase2 Driver ${suffix}`,phone:'9876543210',licence_number:`CG${suffix}`});
const driverB=await create(b,'drivers',orgB,userB,{full_name:`Phase2 Driver B ${suffix}`,phone:'9876543211',licence_number:`CB${suffix}`});
await verify('drivers',driverA,orgA,{phone:'9876543212'});
const badDriverLink=await a.from('vehicles').insert({organization_id:orgA,created_by:userA,registration_number:`CG04X${suffix}`,vehicle_type:'Truck',ownership_type:'owned',driver_id:driverB.id});ok(Boolean(badDriverLink.error),'vehicle composite FK rejects foreign tenant driver');
const badVendorLink=await a.from('vehicles').insert({organization_id:orgA,created_by:userA,registration_number:`CG04Y${suffix}`,vehicle_type:'Truck',ownership_type:'hired',vendor_id:vendorB.id});ok(Boolean(badVendorLink.error),'vehicle composite FK rejects foreign tenant vendor');
const badAddressLink=await b.from('customer_addresses').insert({organization_id:orgB,created_by:userB,customer_id:customerA.id,label:'Bad',address:'Bad',city:'Raipur',state:'CG'});ok(Boolean(badAddressLink.error),'address composite FK rejects foreign tenant customer');
const vehicleA=await create(a,'vehicles',orgA,userA,{registration_number:`CG04A${suffix}`,vehicle_type:'Truck',ownership_type:'owned',driver_id:driverA.id});
await verify('vehicles',vehicleA,orgA,{model:'Phase2 test model'});
const branchA=await create(a,'branches',orgA,userA,{name:`Phase2 Branch ${suffix}`,city:'Raipur',state:'Chhattisgarh'});
await verify('branches',branchA,orgA,{city:'Bilaspur'});
const maintenanceA=await create(a,'vehicle_maintenance',orgA,userA,{vehicle_id:vehicleA.id,service_type:'Oil change',scheduled_on:'2026-12-20',cost:1500});
await verify('vehicle_maintenance',maintenanceA,orgA,{notes:'Checked'});
const badCompleted=await a.from('vehicle_maintenance').insert({organization_id:orgA,created_by:userA,vehicle_id:vehicleA.id,service_type:'Bad completion',scheduled_on:'2026-12-20',status:'completed'});ok(Boolean(badCompleted.error),'maintenance completion date constraint enforced');
const badMaintenanceLink=await b.from('vehicle_maintenance').insert({organization_id:orgB,created_by:userB,vehicle_id:vehicleA.id,service_type:'Bad service',scheduled_on:'2026-12-20'});ok(Boolean(badMaintenanceLink.error),'maintenance composite FK rejects foreign tenant vehicle');
const docId=crypto.randomUUID(), path=`${orgA}/${docId}/sample.pdf`;
const docA=await create(a,'master_documents',orgA,userA,{id:docId,entity_type:'customer',customer_id:customerA.id,document_type:'contract',storage_path:path,original_name:'sample.pdf',mime_type:'application/pdf',size_bytes:17,issued_on:'2026-12-18',expires_on:'2027-12-18'});
await verify('master_documents',docA,orgA,{document_type:'agreement'});
const badExpiry=await a.from('master_documents').update({expires_on:'2025-01-01'}).eq('id',docId);ok(Boolean(badExpiry.error),'document issue/expiry constraint enforced');
const badDocLink=await b.from('master_documents').insert({organization_id:orgB,created_by:userB,entity_type:'customer',customer_id:customerA.id,document_type:'bad',storage_path:`${orgB}/${crypto.randomUUID()}/bad.pdf`,original_name:'bad.pdf',mime_type:'application/pdf',size_bytes:17});ok(Boolean(badDocLink.error),'document composite FK rejects foreign tenant customer');
const bytes=new TextEncoder().encode('%PDF-1.4\n%%EOF\n');
const upload=await a.storage.from('master-documents').upload(path,bytes,{contentType:'application/pdf',upsert:false});ok(!upload.error,'owner private document upload');
const ownSigned=await a.storage.from('master-documents').createSignedUrl(path,60);ok(Boolean(ownSigned.data?.signedUrl),'owner signed URL generation');
const crossSigned=await b.storage.from('master-documents').createSignedUrl(path,60);ok(Boolean(crossSigned.error),'cross tenant signed URL denied');
const crossDownload=await b.storage.from('master-documents').download(path);ok(Boolean(crossDownload.error),'cross tenant storage download denied');
const crossUpload=await b.storage.from('master-documents').upload(path,bytes,{contentType:'application/pdf',upsert:false});ok(Boolean(crossUpload.error),'cross tenant storage upload denied');
const crossRemove=await b.storage.from('master-documents').remove([path]);ok(Boolean(crossRemove.error) || (crossRemove.data?.length??0)===0,'cross tenant storage delete denied');
const ownDownload=await a.storage.from('master-documents').download(path);ok(!ownDownload.error,'owner private download');
const removedFile=await a.storage.from('master-documents').remove([path]);ok(!removedFile.error,'owner document delete');
for(const [table,row] of [['master_documents',docA],['vehicle_maintenance',maintenanceA],['branches',branchA],['vehicles',vehicleA],['customer_addresses',addressA],['drivers',driverA],['customers',customerA],['transport_vendors',vendorA]]){
 const {data,error}=await a.from(table).delete().eq('organization_id',orgA).eq('id',row.id).select('id');ok(!error && data?.length===1,`${table} owner delete`);
}
for(const [table,row] of [['drivers',driverB],['transport_vendors',vendorB]]) {const {error}=await b.from(table).delete().eq('id',row.id);ok(!error,`${table} second tenant cleanup`);}
console.log('PASS Phase 2 authenticated tenant CRUD and storage integration suite');
