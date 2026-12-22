import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
if (!vars.NEXT_PUBLIC_SUPABASE_URL.includes('jltdttjagbyuskofmsfq')) throw Error('Confirmed development project required');
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const api = createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const signed = await api.auth.signInWithPassword(users.a);
if (signed.error || !signed.data.user?.email_confirmed_at) throw Error('Verified normal owner required');
const fixture = await api.from('notifications').select('id,organization_id').eq('title', 'Phase 8 test trip update').limit(1).single();
if (fixture.error || !fixture.data) throw Error('Development notification fixture required');
const reset = await api.from('notifications').update({ read_at: null }).eq('id', fixture.data.id);
if (reset.error) throw Error('Could not reset test notification');
const browser = await chromium.launch({ headless: true });
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
try {
  const page = await browser.newPage({ baseURL: process.env.TEST_APP_URL || 'http://localhost:3008' });
  await page.goto('/login');
  await page.getByLabel('Work email').fill(users.a.email);
  await page.getByLabel('Password', { exact: true }).fill(users.a.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/dashboard', { timeout: 30000 });
  await page.getByLabel('Organization').selectOption(fixture.data.organization_id);
  await page.getByRole('button', { name: 'Switch organization' }).click();
  await page.waitForURL('**/dashboard', { timeout: 30000 });
  await page.getByRole('link', { name: 'Notifications' }).click();
  await page.getByRole('heading', { name: 'Notifications' }).waitFor();
  ok(await page.getByText('Phase 8 test trip update').count() === 1, 'browser inbox displays persisted own notification');
  await page.getByRole('button', { name: 'Mark read' }).click();
  await page.getByRole('button', { name: 'Mark read' }).waitFor({ state: 'detached' });
  ok(true, 'browser marks notification read');
  await page.getByLabel('Trip status notifications').selectOption('false');
  await Promise.all([page.waitForResponse(response => response.url().includes('/notifications') && response.request().method() === 'POST'), page.getByRole('button', { name: 'Save' }).click()]);
  await page.reload();
  ok(await page.getByLabel('Trip status notifications').inputValue() === 'false', 'browser saves disabled preference');
  await page.getByLabel('Trip status notifications').selectOption('true');
  await Promise.all([page.waitForResponse(response => response.url().includes('/notifications') && response.request().method() === 'POST'), page.getByRole('button', { name: 'Save' }).click()]);
  await page.reload();
  ok(await page.getByLabel('Trip status notifications').inputValue() === 'true', 'browser reenables preference');
  console.log(`PASS Phase 8 notification browser: ${passed} assertions`);
} finally {
  await browser.close();
  await api.auth.signOut({ scope: 'global' });
}
