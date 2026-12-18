import fs from 'node:fs';
import crypto from 'node:crypto';
import {chromium} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
const vars=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];}));
const account=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/tmp/logiflow-phase3-test-users.json','utf8')).a;
const client=createClient(vars.NEXT_PUBLIC_SUPABASE_URL,vars.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const auth=await client.auth.signInWithPassword({email:account.email,password:account.password});if(auth.error||!auth.data.user?.email_confirmed_at)throw new Error('Verified normal user required');
const marker=crypto.randomBytes(4).toString('hex');
async function rpc(name,args){const {data,error}=await client.rpc(name,args);if(error)throw error;return data;}
const org=await rpc('create_organization',{p_name:`Browser Operations ${marker}`,p_phone:'9876543210',p_city:'Raipur',p_state:'Chhattisgarh'});
async function insert(table,data){const {data:row,error}=await client.from(table).insert({organization_id:org,created_by:auth.data.user.id,...data}).select('id').single();if(error)throw error;return row.id;}
await insert('customers',{company_name:`Browser Customer ${marker}`,phone:'9876543210'});
await insert('vehicles',{registration_number:`CG04T${marker}`,vehicle_type:'Truck',ownership_type:'owned',payload_capacity:1,capacity_unit:'tonne'});
await insert('drivers',{full_name:`Browser Driver ${marker}`,phone:'9876543211',licence_number:`BLIC${marker}`});
const browser=await chromium.launch({headless:true});const page=await browser.newPage({baseURL:process.env.TEST_APP_URL||vars.NEXT_PUBLIC_APP_URL,acceptDownloads:true});
function ok(condition,label){if(!condition)throw new Error(label);console.log('PASS',label);}
try{
 await page.goto('/login');await page.getByLabel('Work email').fill(account.email);await page.getByLabel('Password',{exact:true}).fill(account.password);await page.getByRole('button',{name:'Sign in'}).click();await page.waitForURL('**/dashboard',{timeout:30000});
 await page.getByLabel('Organization').selectOption(org);await page.getByRole('button',{name:'Switch organization'}).click();await page.waitForURL('**/dashboard',{timeout:30000});
 await page.goto('/bookings');await page.getByLabel('Customer').selectOption({label:`Browser Customer ${marker}`});
 for(const [label,value] of Object.entries({'Consignor':'Browser Shipper','Consignee':'Browser Receiver','Pickup address':'Raipur warehouse','Delivery address':'Nagpur warehouse','Material description':'Test cargo','Quantity':'5','Weight (kg)':'500','Freight rate (INR)':'100'}))await page.getByLabel(label,{exact:true}).fill(value);
 await page.getByRole('button',{name:'Create draft'}).click();await page.getByRole('status').waitFor({timeout:30000});ok(true,'browser booking creation');
 const bookingLink=page.locator('section').getByRole('link',{name:/^BOOKING-/}).first();await bookingLink.click();await page.getByRole('heading',{name:/^BOOKING-/}).waitFor();
 await page.getByRole('button',{name:'Duplicate as draft'}).click();await page.getByRole('heading',{name:/^BOOKING-/}).waitFor();ok(await page.getByText('duplicated').count()>0,'browser booking duplication and history');
 await page.getByRole('button',{name:'Confirm',exact:true}).click();await page.getByText('confirmed').first().waitFor();ok(true,'browser booking confirmation');
 await page.goto('/trips');await page.getByLabel('Origin').fill('Raipur');await page.getByLabel('Destination').fill('Nagpur');await page.getByLabel('Planned departure').fill('2027-02-10T10:00');await page.getByLabel('Planned arrival').fill('2027-02-11T10:00');await page.getByRole('button',{name:'Create draft trip'}).click();await page.getByRole('heading',{name:/^TRIP-/}).waitFor({timeout:30000});ok(true,'browser trip creation');
 await page.getByLabel('Stop name').fill('Bhilai');await page.getByRole('button',{name:'Add stop'}).click();await page.getByText(/Bhilai · planned/).waitFor();ok(true,'browser route stop creation');
 await page.getByRole('button',{name:'Schedule trip'}).click();await page.getByRole('button',{name:'Assign vehicle and driver'}).waitFor();
 await page.getByLabel('Vehicle').selectOption({index:1});await page.getByLabel('Driver').selectOption({index:1});await page.getByRole('button',{name:'Assign vehicle and driver'}).click();await page.getByText(/vehicle assigned/).first().waitFor();ok(true,'browser assignment');
 await page.getByLabel('Confirmed booking').selectOption({index:1});await page.getByLabel('Quantity to allocate').fill('5');await page.getByRole('button',{name:'Allocate cargo'}).click();await page.getByRole('button',{name:'Issue LR'}).waitFor();ok(true,'browser cargo allocation');
 await page.getByRole('button',{name:'Issue LR'}).click();await page.getByRole('heading',{name:'Lorry Receipt'}).waitFor();ok(true,'browser LR issue');
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('link',{name:'Download PDF'}).click()]);const pdf=await fs.promises.readFile(await download.path());ok(pdf.subarray(0,5).toString()==='%PDF-','browser direct LR PDF download');
 await page.getByLabel('Reason',{exact:true}).fill('Corrected shipper details');await page.getByLabel('Consignor').fill('Revised Shipper');await page.getByRole('button',{name:'Save amendment'}).click();await page.getByText('Version 2').waitFor();ok(true,'browser LR amendment');
}finally{await browser.close();}
