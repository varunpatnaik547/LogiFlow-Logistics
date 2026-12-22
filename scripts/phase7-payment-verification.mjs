import fs from 'node:fs';
import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { chromium } from '@playwright/test';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const fixture = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_PAID_FIXTURE || '/tmp/logiflow-phase7-paid-fixture.json', 'utf8'));
if (!vars.NEXT_PUBLIC_SUPABASE_URL.includes('jltdttjagbyuskofmsfq') || !process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_') || !process.env.RAZORPAY_KEY_SECRET) throw Error('Confirmed development/test configuration required');
const client = createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const signed = await client.auth.signInWithPassword(users.a);
if (signed.error) throw Error('Verified owner sign-in required');
const { data: captures, error } = await client.from('saas_billing_events').select('provider_payment_id').eq('organization_id', fixture.organizationId).eq('event_type', 'payment.captured').order('occurred_at', { ascending: true }).limit(1);
if (error || captures?.length !== 1) throw Error('Captured Test Mode payment required');
const paymentId = captures[0].provider_payment_id;
const auth = `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')}`;
const provider = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}`, { headers: { Authorization: auth }, signal: AbortSignal.timeout(15_000) });
if (!provider.ok) throw Error('Provider payment fetch failed');
const payment = await provider.json();
if (payment.status !== 'captured' || payment.currency !== 'INR' || !/^inv_[A-Za-z0-9]{6,64}$/.test(payment.invoice_id || '')) throw Error('Provider payment is not captured or invoiced');
const invoiceResponse = await fetch(`https://api.razorpay.com/v1/invoices/${payment.invoice_id}`, { headers: { Authorization: auth }, signal: AbortSignal.timeout(15_000) });
if (!invoiceResponse.ok) throw Error('Provider invoice fetch failed');
const invoice = await invoiceResponse.json();
if (invoice.subscription_id !== fixture.subscriptionId || invoice.payment_id !== paymentId || invoice.status !== 'paid') throw Error('Provider invoice does not link payment to subscription');
const signature = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${paymentId}|${fixture.subscriptionId}`).digest('hex');
const browser = await chromium.launch({ headless: true });
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
async function pageFor(user) {
  const page = await browser.newPage({ baseURL: process.env.TEST_APP_URL || 'http://127.0.0.1:3006' });
  await page.goto('/login');
  await page.getByLabel('Work email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/(dashboard|customer|driver)/, { timeout: 45_000 });
  return page;
}
try {
  const owner = await pageFor(users.a);
  const body = { paymentId, subscriptionId: fixture.subscriptionId, signature };
  const tampered = await owner.request.post('/api/billing/razorpay/verify', { data: { ...body, signature: '0'.repeat(64) }, timeout: 60_000 });
  ok(tampered.status() === 401, 'owner payment verification rejects invalid signature');
  const verified = await owner.request.post('/api/billing/razorpay/verify', { data: body, timeout: 60_000 });
  const result = await verified.json();
  ok(verified.status() === 200 && result.status === 'verified_awaiting_webhook', 'owner verifies actual captured Test Mode payment and subscription');
  const other = await pageFor(users.c);
  const foreign = await other.request.post('/api/billing/razorpay/verify', { data: body, timeout: 60_000 });
  ok(foreign.status() === 404, 'independent owner cannot verify foreign subscription payment');
  await owner.close(); await other.close();
  console.log(`PASS Phase 7 payment verification: ${passed} assertions`);
} catch (error) {
  console.log(`Payment verification test failed: ${error instanceof Error ? error.name : 'unknown'}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  await client.auth.signOut({ scope: 'global' });
}
