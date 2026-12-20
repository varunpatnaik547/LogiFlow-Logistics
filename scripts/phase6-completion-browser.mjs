import fs from 'node:fs';
import {chromium} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
const vars=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)]}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase6-test-users.json','utf8'));
const make=()=>createClient(vars.NEXT_PUBLIC_SUPABASE_URL,vars.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(20000)})}});
const apiA=make(),apiC=make();for(const [api,user] of [[apiA,users.a],[apiC,users.c]]){const result=await api.auth.signInWithPassword(user);if(result.error)throw Error('Three-account browser fixture requires verified A and C')}
async function latestOrg(client,pattern){for(let attempt=0;attempt<3;attempt++){const result=await client.from('organizations').select('id').like('name',pattern).order('created_at',{ascending:false}).limit(1).single();if(result.data)return result.data.id;if(!result.error)break;await new Promise(resolve=>setTimeout(resolve,500))}return null}
const orgA=await latestOrg(apiA,'Phase6 Complete A %');
const orgC=await latestOrg(apiC,'Phase6 Complete C %');
if(!orgA||!orgC)throw Error('Three-account integration fixtures missing');
const link=(await apiA.from('customer_account_links').select('customer_id,user_id').eq('organization_id',orgA).limit(1).single()).data;
const ownCustomer=link?.customer_id;
const ownBooking=(await apiA.from('bookings').select('id').eq('organization_id',orgA).eq('customer_id',ownCustomer).eq('status','delivered').limit(1).single()).data?.id;
const foreignCustomer=(await apiC.from('customers').select('id').eq('organization_id',orgC).limit(1).single()).data?.id;
const allocation=(await apiA.from('trip_bookings').select('id').eq('organization_id',orgA).eq('booking_id',ownBooking).limit(1).single()).data?.id;
const ownPod=(await apiA.from('proof_of_delivery').select('id').eq('organization_id',orgA).eq('trip_booking_id',allocation).eq('status','verified').limit(1).single()).data?.id;
const siblingPod=(await apiA.from('proof_of_delivery').select('id').eq('organization_id',orgA).neq('trip_booking_id',allocation).eq('status','verified').limit(1).single()).data?.id;
const ownInvoice=(await apiA.from('freight_invoices').select('id').eq('organization_id',orgA).eq('customer_id',ownCustomer).eq('status','issued').limit(1).single()).data?.id;
const siblingInvoice=(await apiA.from('freight_invoices').select('id').eq('organization_id',orgA).neq('customer_id',ownCustomer).eq('status','issued').limit(1).single()).data?.id;
if(!ownCustomer||!foreignCustomer||!ownBooking||!ownPod||!siblingPod||!ownInvoice||!siblingInvoice)throw Error('Verified portal fixtures missing');
const browser=await chromium.launch({headless:true});let passed=0;
function ok(v,label){if(!v)throw Error(label);passed++;console.log('PASS',label)}
async function signIn(page,user){await page.goto('/login');await page.getByLabel('Work email').fill(user.email);await page.getByLabel('Password',{exact:true}).fill(user.password);await page.getByRole('button',{name:'Sign in'}).click();try{await page.waitForURL(/\/(dashboard|customer|driver)(\?.*)?$/,{timeout:30000})}catch(error){console.log('Sign-in diagnostics',{url:page.url(),alerts:await page.getByRole('alert').allTextContents()});throw error}}
async function switchTo(page,org,destination){let present=false;for(let attempt=0;attempt<3;attempt++){present=await page.locator(`select[name="organization_id"] option[value="${org}"]`).count()>0;if(present)break;await page.reload({waitUntil:'domcontentloaded'})}if(!present)throw Error('Organization selector unavailable');await page.getByLabel('Organization').selectOption(org);await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),page.getByRole('button',{name:'Switch organization'}).click()]);await page.waitForURL(`**/${destination}`,{timeout:30000})}
const baseURL=process.env.TEST_APP_URL||'http://localhost:3007';
async function request(page,path,options){try{return await page.request.get(path,{timeout:60000,...options})}catch{throw Error('Browser API request timed out')}}
try{
 const owner=await browser.newPage({baseURL,acceptDownloads:true});await signIn(owner,users.a);await switchTo(owner,orgA,'dashboard');
 await owner.goto('/reports?kind=shipments');await owner.getByRole('heading',{name:'Reports'}).waitFor();ok(await owner.getByRole('option',{name:'Shipment status'}).count()===1,'browser shows operational and financial report catalog');
 for(const [kind,header] of [['shipments','booking_number'],['fleet','registration_number'],['revenue','invoice_number'],['expenses','direct_expenses'],['receivables','outstanding'],['trips','trip_contribution']]){const dates=kind==='fleet'?'&from=2027-01-01&to=2027-01-31':'';const response=await request(owner,`/api/reports/export?kind=${kind}${dates}`);ok(response.status()===200&&(await response.text()).includes(header),`owner exports ${kind} report`)}
 const ownExport=await request(owner,`/api/reports/export?kind=shipments&customer=${ownCustomer}`);const ownCsv=await ownExport.text();ok(ownExport.status()===200&&ownCsv.includes(ownCustomer)&&!ownCsv.includes(foreignCustomer),'owner customer filter exports only own-organization shipments');
 const invalid=await request(owner,'/api/reports/export?kind=fleet&from=2025-01-01&to=2027-01-01');ok(invalid.status()===400,'fleet date range validation enforced through direct route');
 await owner.goto('/reports?kind=shipments&page=2');ok(await owner.getByText(/page 2 of/).count()===1,'operational report page two renders real tenant shipments');
 const customer=await browser.newPage({baseURL,acceptDownloads:true});await signIn(customer,users.b);await switchTo(customer,orgA,'customer');let portalReady=false;for(let attempt=0;attempt<3;attempt++){try{await customer.goto('/customer',{waitUntil:'domcontentloaded',timeout:30000});await customer.getByRole('heading',{name:'My shipments'}).waitFor({timeout:10000});portalReady=true;break}catch{await new Promise(resolve=>setTimeout(resolve,500))}}if(!portalReady)throw Error('Customer portal unavailable after retries');
 ok(await customer.getByRole('link',{name:'Download verified proof of delivery'}).count()===1,'portal shows only linked verified POD');
 const podResponse=await request(customer,`/api/customer/pod/${ownPod}`);ok(podResponse.status()===200&&(await podResponse.body()).length>0,'customer downloads manager-verified own POD');
 const siblingPodResponse=await request(customer,`/api/customer/pod/${siblingPod}`,{maxRedirects:0});ok(siblingPodResponse.status()===404,'sibling customer POD route denied');
 const [invoiceDownload]=await Promise.all([customer.waitForEvent('download'),customer.getByRole('link',{name:'Download invoice PDF'}).first().click()]);const invoiceBytes=await fs.promises.readFile(await invoiceDownload.path());ok(invoiceBytes.subarray(0,5).toString()==='%PDF-','customer downloads own issued invoice PDF');
 const siblingInvoiceResponse=await request(customer,`/api/customer/invoices/${siblingInvoice}/pdf`,{maxRedirects:0});ok(siblingInvoiceResponse.status()===404,'sibling invoice PDF route denied');
 const deniedExport=await request(customer,'/api/reports/export?kind=shipments',{maxRedirects:0});ok(deniedExport.status()!==200,'customer cannot export internal reports directly');
 ok(await customer.getByRole('heading',{name:'Payments'}).count()===1&&await customer.getByText(/P6-OWN-/).count()>0,'portal shows linked customer payment history');
 let secondPage=false;for(let attempt=0;attempt<3;attempt++){await customer.goto('/customer?shipments=2');secondPage=await customer.getByText('Page 2').count()>0;if(secondPage)break;await new Promise(resolve=>setTimeout(resolve,500))}ok(secondPage,'customer shipment pagination works in browser');
 await owner.goto('/tracking-links');await owner.getByRole('heading',{name:'Public tracking links'}).waitFor();await owner.locator('select[name="booking_id"]').selectOption(ownBooking);await owner.getByRole('button',{name:'Create link'}).click();const oneTime=owner.getByLabel('One-time tracking link');await oneTime.waitFor();const url=await oneTime.inputValue();const token=url.split('/').pop();ok(/^[0-9a-f]{64}$/.test(token),'browser creates one-time high-entropy tracking link');
 const publicPage=await browser.newPage({baseURL});await publicPage.goto(`/track/${token}`);ok(await publicPage.getByText('Delivered',{exact:true}).count()===1,'anonymous public page shows minimal delivery status');
 const publicApi=await request(publicPage,`/api/public/track/${token}`);const body=await publicApi.json();ok(publicApi.status()===200&&Object.keys(body).sort().join(',')==='expected_delivery,status','public API omits finance, contacts and internal data');
 const newest=(await apiA.from('public_tracking_links').select('id').eq('organization_id',orgA).order('created_at',{ascending:false}).limit(1).single()).data?.id;
 if(!newest)throw Error('New tracking link metadata unavailable');
 const revokedByManager=await apiA.rpc('revoke_public_tracking_link',{p_org:orgA,p_link:newest});if(revokedByManager.error)throw Error('Manager could not revoke link');
 const revoked=await request(publicPage,`/api/public/track/${token}`);ok(revoked.status()===404,'manager revocation invalidates public link through HTTP');
 const other=await browser.newPage({baseURL});await signIn(other,users.c);if(await other.getByLabel('Organization').inputValue()!==orgC)await switchTo(other,orgC,'dashboard');const foreignExport=await request(other,'/api/reports/export?kind=shipments');const foreignCsv=await foreignExport.text();ok(foreignExport.status()===200&&foreignCsv.includes(foreignCustomer)&&!foreignCsv.includes(ownCustomer),'independent owner export excludes first organization');
 const firstExport=await request(owner,'/api/reports/export?kind=shipments');ok(!(await firstExport.text()).includes(foreignCustomer),'first owner export excludes independent organization');
 console.log(`PASS Phase 6 completion browser: ${passed} assertions`);
}finally{await browser.close()}
