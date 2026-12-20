import fs from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase4-test-users.json', 'utf8'));
const api = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const login = await api.auth.signInWithPassword(users.a);
if (login.error) throw Error('Verified owner login required');
const apiB = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const loginB = await apiB.auth.signInWithPassword(users.b);
if (loginB.error) throw Error('Verified independent owner login required');
const org = (await api.from('organizations').select('id').like('name', 'Phase6 Portal %').order('created_at', { ascending: false }).limit(1).single()).data?.id;
if (!org) throw Error('Phase 6 portal fixture unavailable');
const independentOrg = (await apiB.from('organizations').select('id').like('name', 'Phase6 Independent %').order('created_at', { ascending: false }).limit(1).single()).data?.id;
if (!independentOrg) throw Error('Independent Phase 6 organization unavailable');
const ownCustomer = (await api.from('customers').select('id').eq('organization_id', org).limit(1).single()).data?.id;
const otherCustomer = (await apiB.from('customers').select('id').eq('organization_id', independentOrg).limit(1).single()).data?.id;
if (!ownCustomer || !otherCustomer) throw Error('Independent customer fixtures unavailable');
const lr = (await api.from('lorry_receipts').select('id,lr_number').eq('organization_id', org).order('created_at', { ascending: false }).limit(1).single()).data;
if (!lr) throw Error('Phase 6 LR fixture unavailable');
const browser = await chromium.launch({ headless: true });
let passed = 0;
async function request(page,path,options){try{return await page.request.get(path,{timeout:60000,...options})}catch{throw Error('Browser API request timed out')}}
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
async function signIn(page, account) { await page.goto('/login'); await page.getByLabel('Work email').fill(account.email); await page.getByLabel('Password', { exact: true }).fill(account.password); await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForURL(/\/(dashboard|customer|driver)(\?.*)?$/, { timeout: 30000 }); }
async function switchTo(page, destination) { await page.getByLabel('Organization').selectOption(org); await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}), page.getByRole('button', { name: 'Switch organization' }).click()]); await page.waitForURL(`**/${destination}`, { timeout: 30000 }); }
try {
  const owner = await browser.newPage({ baseURL: process.env.TEST_APP_URL || 'http://localhost:3006' });
  await signIn(owner, users.a); await switchTo(owner, 'dashboard');
  await owner.goto('/reports'); await owner.getByRole('heading', { name: 'Reports' }).waitFor();
  ok(await owner.getByRole('link', { name: 'Download CSV' }).count() === 1, 'owner sees reporting page');
  const exportResponse = await request(owner,'/api/reports/export?kind=trips');
  ok(exportResponse.status() === 200 && (await exportResponse.text()).includes('trip_number'), 'owner downloads tenant trip CSV');
  const invoiceResponse = await request(owner,'/api/reports/export?kind=invoices');
  ok(invoiceResponse.status() === 200 && (await invoiceResponse.text()).includes('invoice_number'), 'owner downloads tenant invoice CSV');
  const invalid = await request(owner,'/api/reports/export?kind=trips&from=2027-02-01&to=2027-01-01');
  ok(invalid.status() === 400, 'invalid report date range rejected');
  const customer = await browser.newPage({ baseURL: process.env.TEST_APP_URL || 'http://localhost:3006', acceptDownloads: true });
  await signIn(customer, users.b); await switchTo(customer, 'customer'); await customer.goto('/customer');
  await customer.getByRole('heading', { name: 'My shipments' }).waitFor();
  const lrLinks = await customer.getByRole('link', { name: `Download LR ${lr.lr_number}` }).count();
  if (lrLinks !== 1) console.log('Portal diagnostics', { url: customer.url(), headings: await customer.getByRole('heading').allTextContents(), alerts: await customer.getByRole('alert').allTextContents(), links: await customer.getByRole('link').allTextContents() });
  ok(lrLinks === 1, 'customer portal displays only linked LR download');
  const [download] = await Promise.all([customer.waitForEvent('download'), customer.getByRole('link', { name: `Download LR ${lr.lr_number}` }).click()]);
  const pdf = await fs.promises.readFile(await download.path());
  ok(pdf.subarray(0, 5).toString() === '%PDF-', 'customer downloads authorized LR PDF');
  const deniedReport = await request(customer,'/api/reports/export?kind=trips', { maxRedirects: 0 });
  ok(deniedReport.status() !== 200, 'customer cannot export finance report directly');
  const unknownPod = await request(customer,`/api/customer/pod/${crypto.randomUUID()}`, { maxRedirects: 0 });
  ok(unknownPod.status() === 404, 'customer cannot download unknown POD directly');
  await customer.getByLabel('Organization').selectOption(independentOrg);
  await Promise.all([customer.waitForURL('**/dashboard', { timeout: 30000 }), customer.getByRole('button', { name: 'Switch organization' }).click()]);
  const independentExport = await request(customer,'/api/reports/export?kind=shipments');
  const independentCsv = await independentExport.text();
  ok(independentExport.status() === 200 && independentCsv.includes(otherCustomer) && !independentCsv.includes(ownCustomer), 'independent owner export excludes first tenant');
  const ownerExport = await request(owner,'/api/reports/export?kind=shipments');
  const ownerCsv = await ownerExport.text();
  if (!(ownerExport.status() === 200 && ownerCsv.includes(ownCustomer) && !ownerCsv.includes(otherCustomer))) console.log('Owner export diagnostics', { status: ownerExport.status(), selectedOrganization: await owner.getByLabel('Organization').inputValue(), ownCustomerPresent: ownerCsv.includes(ownCustomer), foreignCustomerPresent: ownerCsv.includes(otherCustomer), rows: ownerCsv.split('\n').length - 1 });
  ok(ownerExport.status() === 200 && ownerCsv.includes(ownCustomer) && !ownerCsv.includes(otherCustomer), 'first owner export excludes independent tenant');
  await customer.close(); await owner.close();
  console.log(`PASS Phase 6 browser: ${passed} assertions`);
} finally { await browser.close(); }
