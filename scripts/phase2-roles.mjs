import fs from 'node:fs';
import crypto from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
const config=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];}));
const accounts=JSON.parse(fs.readFileSync('/tmp/logiflow-phase1-test-users.json','utf8'));
const make=()=>createClient(config.NEXT_PUBLIC_SUPABASE_URL,config.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const a=make(),b=make();for(const [c,u] of [[a,accounts.a],[b,accounts.b]]){const {error}=await c.auth.signInWithPassword({email:u.email,password:u.password});if(error)throw error;}
const aid=(await a.auth.getUser()).data.user.id,bid=(await b.auth.getUser()).data.user.id;
function ok(value,label){if(!value)throw new Error(label);console.log('PASS',label);}
for(const [role,canRead,canWrite,canBranch] of [['operations_manager',true,true,true],['booking_executive',true,true,false],['accountant',true,false,false],['driver',false,false,false],['customer',false,false,false]]){
 const marker=crypto.randomBytes(4).toString('hex');
 const created=await a.rpc('create_organization',{p_name:`Phase2 role ${role} ${marker}`,p_phone:'9876543210',p_city:'Raipur',p_state:'Chhattisgarh'});if(created.error)throw created.error;const org=created.data;
 const row=await a.from('customers').insert({organization_id:org,created_by:aid,company_name:`Role Customer ${marker}`,phone:'9876543210'}).select('id').single();if(row.error)throw row.error;
 const invited=await a.rpc('invite_member',{p_organization_id:org,p_email:accounts.b.email,p_role:role});if(invited.error)throw invited.error;
 const accepted=await b.rpc('accept_invitation',{p_token:invited.data});ok(!accepted.error&&accepted.data===org,`${role} invitation accepted`);
 const read=await b.from('customers').select('id').eq('id',row.data.id);ok(!read.error&&(read.data.length===1)===canRead,`${role} customer read permission`);
 const insert=await b.from('customers').insert({organization_id:org,created_by:bid,company_name:`Role Insert ${marker}`,phone:'9876543211'}).select('id').single();ok((!insert.error)===canWrite,`${role} customer write permission`);
 const branch=await b.from('branches').insert({organization_id:org,created_by:bid,name:`Role Branch ${marker}`}).select('id').single();ok((!branch.error)===canBranch,`${role} branch write permission`);
 if(insert.data)await b.from('customers').delete().eq('id',insert.data.id);
 if(branch.data)await b.from('branches').delete().eq('id',branch.data.id);
 await a.from('customers').delete().eq('id',row.data.id);
}
console.log('PASS Phase 2 normal-user role matrix');
