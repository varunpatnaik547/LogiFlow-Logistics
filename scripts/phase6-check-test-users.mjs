import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(line=>line.includes('=')).map(line=>{const at=line.indexOf('=');return[line.slice(0,at),line.slice(at+1)]}));
const path=process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase6-test-users.json';
const users=JSON.parse(fs.readFileSync(path,'utf8'));
let failed=false;
for(const label of ['a','b','c']){
 if(!users[label]||typeof users[label].email!=='string'||typeof users[label].password!=='string'){
  console.log(`${label.toUpperCase()}: missing_or_incomplete`);failed=true;continue;
 }
 const client=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.auth.signInWithPassword(users[label]);
 const verified=Boolean(data.user?.email_confirmed_at);
 console.log(`${label.toUpperCase()}: ${error?.code??(verified?'OK':'not_verified')}`);
 if(error||!verified)failed=true;
}
if(failed)process.exitCode=1;
