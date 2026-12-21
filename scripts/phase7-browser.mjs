import fs from 'node:fs';
import { chromium } from '@playwright/test';

const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const browser = await chromium.launch({ headless: true });
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
async function signIn(page, user) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/(dashboard|customer|driver)(\?.*)?$/, { timeout: 45000 });
}
try {
  const owner = await browser.newPage({ baseURL: process.env.TEST_APP_URL || 'http://localhost:3006' });
  await signIn(owner, users.a);
  await owner.goto('/billing');
  await owner.getByRole('heading', { name: 'Plan and usage' }).waitFor();
  ok(await owner.getByText('₹999', { exact: false }).count() > 0 && await owner.getByText('₹2,499', { exact: false }).count() > 0 && await owner.getByText('₹4,999', { exact: false }).count() > 0, 'owner sees approved paid catalog');
  ok(await owner.getByRole('heading', { name: 'Subscription history' }).count() === 1 && await owner.getByRole('heading', { name: 'Billing history' }).count() === 1, 'owner sees subscription and billing history sections');
  await owner.goto('/platform');
  await owner.getByRole('heading', { name: 'Platform administration' }).waitFor();
  ok(await owner.getByRole('heading', { name: 'Plan management' }).count() === 1 && await owner.getByRole('heading', { name: 'Organizations' }).count() === 1, 'explicit admin opens platform control plane');
  ok(await owner.getByRole('heading', { name: /SaaS billing report/ }).count() === 1 && await owner.getByRole('heading', { name: 'Recent platform audit' }).count() === 1, 'admin sees billing report and audit');
  const disabled = await owner.request.post('/api/billing/razorpay/webhook', { data: '{}', timeout: 30000 });
  ok(disabled.status() === 503, 'Razorpay test webhook remains disabled');
  const checkout = await owner.request.post('/api/billing/razorpay/checkout', { data: { plan: 'starter', requestKey: crypto.randomUUID() }, timeout: 30000 });
  ok(checkout.status() === 503, 'owner checkout remains disabled without server reconciliation configuration');
  const refund = await owner.request.post('/api/platform/refunds', { data: { paymentId: 'pay_TEST123456', amountPaise: 100, requestKey: crypto.randomUUID() }, timeout: 30000 });
  ok(refund.status() === 503, 'platform refund remains disabled without server reconciliation configuration');
  ok(await owner.getByRole('button', { name: /Subscribe to/ }).count() === 0, 'checkout buttons are hidden while disabled');
  const other = await browser.newPage({ baseURL: process.env.TEST_APP_URL || 'http://localhost:3006' });
  await signIn(other, users.c);
  await other.goto('/platform');
  ok(await other.getByText('Platform administrator access required.').count() === 1, 'independent owner cannot open platform control plane');
  await other.goto('/billing');
  await other.getByRole('heading', { name: 'Plan and usage' }).waitFor();
  ok(await other.getByText('₹999', { exact: false }).count() > 0, 'independent owner sees own plan page');
  await owner.close(); await other.close();
  console.log(`PASS Phase 7 browser: ${passed} assertions`);
} finally { await browser.close(); }
