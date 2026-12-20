import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(line=>line.includes('=')).map(line=>{const at=line.indexOf('=');return[line.slice(0,at),line.slice(at+1)]}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase6-test-users.json','utf8'));
const client=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
let signed=false;
for(let attempt=0;attempt<4;attempt++){
 try{const result=await client.auth.signInWithPassword(users.a);signed=!result.error;if(signed)break}catch{}
 await new Promise(resolve=>setTimeout(resolve,1000));
}
if(!signed)throw Error('Could not authenticate A to revoke test sessions');
let revoked=false;
for(let attempt=0;attempt<4;attempt++){
 try{const result=await client.auth.signOut({scope:'global'});revoked=!result.error;if(revoked)break}catch{}
 await new Promise(resolve=>setTimeout(resolve,1000));
}
if(!revoked)throw Error('Could not revoke A refresh sessions');
console.log('Account A refresh sessions revoked globally');
