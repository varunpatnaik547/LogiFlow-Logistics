import fs from 'node:fs';
import crypto from 'node:crypto';
import {chromium} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';

const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase4-test-users.json','utf8'));
const direct=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const signed=await direct.auth.signInWithPassword(users.a);if(signed.error)throw Error('Verified owner sign-in failed');
const oldOrg=(await direct.from('organizations').select('id,name').like('name','Phase4 A %').order('created_at',{ascending:false}).limit(1).single()).data;
const newOrg=(await direct.from('organizations').select('id,name').like('name','Phase5 finance A %').order('created_at',{ascending:false}).limit(1).single()).data;
if(!oldOrg||!newOrg)throw Error('Development finance fixtures missing');
const browser=await chromium.launch({headless:true});const page=await browser.newPage({baseURL:process.env.TEST_APP_URL||'http://localhost:3004'});let passed=0;
function ok(v,label){if(!v)throw Error(label);passed++;console.log('PASS',label)}
async function login(p,user){await p.goto('/login');await p.getByLabel('Work email').fill(user.email);await p.getByLabel('Password',{exact:true}).fill(user.password);await p.getByRole('button',{name:'Sign in'}).click();await p.waitForURL('**/dashboard',{timeout:30000})}
async function switchOrg(p,org){await p.getByLabel('Organization').selectOption(org);await p.getByRole('button',{name:'Switch organization'}).click();await p.waitForURL('**/dashboard',{timeout:30000})}
try{
 await login(page,users.a);await switchOrg(page,oldOrg.id);await page.goto('/finance/settlements');await page.getByRole('heading',{name:'Driver settlements'}).waitFor();
 const balanceLabels=await page.getByText('Opening balance').count();if(!balanceLabels)console.log('settlement diagnostics',{org:oldOrg.id,direct:(await direct.from('driver_settlement_balances').select('id,organization_id,status').eq('organization_id',oldOrg.id)).data,body:(await page.locator('main').innerText()).slice(0,700)});ok(balanceLabels>0,'owner sees settlement statements in browser');
 ok(await page.getByRole('heading',{name:/approved/}).count()>0,'browser shows approved settlement');
 await switchOrg(page,newOrg.id);await page.goto('/finance/advances');await page.getByRole('heading',{name:'Driver advances'}).waitFor();
 const trip=(await direct.from('trips').select('id').eq('organization_id',newOrg.id).not('driver_id','is',null).limit(1).single()).data;if(!trip)throw Error('Assigned advance test trip missing');
 const reference=`UI-${crypto.randomBytes(4).toString('hex')}`;await page.getByLabel('Assigned trip').selectOption(trip.id);await page.getByLabel('Amount (INR)').fill('7.25');await page.getByLabel('Unique reference').fill(reference);await page.getByRole('button',{name:'Record advance'}).click();await page.getByText(reference,{exact:true}).waitFor({timeout:30000});
 const created=await direct.from('driver_advances').select('id,amount,status').eq('organization_id',newOrg.id).eq('reference',reference).single();ok(created.data?.amount===7.25&&created.data.status==='recorded','browser records precise advance through server action');
 const row=page.locator('div.border-t').filter({hasText:reference});await row.getByPlaceholder('Reversal reason').fill('Browser test reversal');await row.getByRole('button',{name:'Reverse'}).click();await page.getByText('Reversed: Browser test reversal').waitFor({timeout:30000});const reversed=await direct.from('driver_advances').select('status').eq('id',created.data.id).single();ok(reversed.data?.status==='reversed','browser reverses advance with retained reason');
 const driverPage=await browser.newPage({baseURL:process.env.TEST_APP_URL||'http://localhost:3004'});await login(driverPage,users.b);await driverPage.getByLabel('Organization').selectOption(oldOrg.id);await driverPage.getByRole('button',{name:'Switch organization'}).click();await driverPage.waitForURL('**/forbidden',{timeout:30000});await driverPage.goto('/finance/settlements');await driverPage.waitForURL('**/forbidden',{timeout:30000});ok(true,'driver role denied finance browser route');await driverPage.close();
 console.log(`PASS Phase 5 finance browser: ${passed} assertions`);
}finally{await browser.close()}
