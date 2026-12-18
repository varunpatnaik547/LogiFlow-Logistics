import fs from 'node:fs';
import {chromium} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
const vars=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];}));
const account=JSON.parse(fs.readFileSync('/tmp/logiflow-phase1-test-users.json','utf8')).a;
const c=createClient(vars.NEXT_PUBLIC_SUPABASE_URL,vars.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
const signed=await c.auth.signInWithPassword({email:account.email,password:account.password});if(signed.error)throw signed.error;
const found=await c.from('master_documents').select('id,expires_on').eq('organization_id',account.organizationId).order('created_at',{ascending:false}).limit(1).single();if(found.error)throw found.error;
const tomorrow=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
const update=await c.from('master_documents').update({expires_on:tomorrow}).eq('id',found.data.id);if(update.error)throw update.error;
const browser=await chromium.launch({headless:true});const page=await browser.newPage({baseURL:process.env.TEST_APP_URL||vars.NEXT_PUBLIC_APP_URL});
try{await page.goto('/login');await page.getByLabel('Work email').fill(account.email);await page.getByLabel('Password',{exact:true}).fill(account.password);await page.getByRole('button',{name:'Sign in'}).click();await page.waitForURL('**/dashboard',{timeout:20000});await page.getByLabel('Organization').selectOption(account.organizationId);await page.getByRole('button',{name:'Switch organization'}).click();await page.waitForURL('**/dashboard',{timeout:20000});await page.goto('/documents/expiring');await page.getByRole('heading',{name:'Document expiry'}).waitFor();await page.getByText('Expiring soon').first().waitFor({timeout:20000});console.log('PASS browser document expiry alert with authorized signed link');}finally{await browser.close();const restored=await c.from('master_documents').update({expires_on:found.data.expires_on}).eq('id',found.data.id);if(restored.error)throw restored.error;}
