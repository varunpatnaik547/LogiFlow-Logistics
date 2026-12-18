import fs from 'node:fs';
import {chromium} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
const vars=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];}));
const account=JSON.parse(fs.readFileSync('/tmp/logiflow-phase1-test-users.json','utf8')).b;
const client=createClient(vars.NEXT_PUBLIC_SUPABASE_URL,vars.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
const signed=await client.auth.signInWithPassword({email:account.email,password:account.password});if(signed.error)throw signed.error;
const memberships=await client.from('organization_members').select('organization_id,role').eq('user_id',signed.data.user.id);
if(memberships.error)throw memberships.error;
const ids=Object.fromEntries(memberships.data.map(x=>[x.role,x.organization_id]));
const browser=await chromium.launch({headless:true});const page=await browser.newPage({baseURL:process.env.TEST_APP_URL||vars.NEXT_PUBLIC_APP_URL});
function ok(value,label){if(!value)throw new Error(label);console.log('PASS',label);}
async function switchTo(role){await page.getByLabel('Organization').selectOption(ids[role]);await page.getByRole('button',{name:'Switch organization'}).click();await page.waitForURL('**/dashboard',{timeout:20000});}
try{
 await page.goto('/login');await page.getByLabel('Work email').fill(account.email);await page.getByLabel('Password',{exact:true}).fill(account.password);await page.getByRole('button',{name:'Sign in'}).click();await page.waitForURL('**/dashboard',{timeout:20000});
 await switchTo('booking_executive');await page.goto('/masters/customers');ok(await page.getByRole('heading',{name:'Customers'}).count()===1&&await page.getByRole('button',{name:'Save',exact:true}).count()===1,'booking executive can manage customers');await page.goto('/masters/branches');ok(await page.getByRole('heading',{name:'Branches'}).count()===1&&await page.getByRole('button',{name:'Save',exact:true}).count()===0,'booking executive cannot manage branches');
 await switchTo('accountant');await page.goto('/masters/customers');ok(await page.getByRole('heading',{name:'Customers'}).count()===1&&await page.getByRole('button',{name:'Save',exact:true}).count()===0,'accountant has read-only master page');
 await switchTo('driver');await page.goto('/masters/customers');await page.waitForURL('**/forbidden',{timeout:20000});ok(true,'driver denied master page');
 await switchTo('customer');await page.goto('/masters/customers');await page.waitForURL('**/forbidden',{timeout:20000});ok(true,'customer denied master page');
}finally{await browser.close();}
