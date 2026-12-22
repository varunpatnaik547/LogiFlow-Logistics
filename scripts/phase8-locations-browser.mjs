import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
if (!vars.NEXT_PUBLIC_SUPABASE_URL.includes('jltdttjagbyuskofmsfq')) throw Error('Confirmed development project required');
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const api = createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const signed = await api.auth.signInWithPassword(users.a);
if (signed.error) throw Error('Verified owner required');
const memberships = await api.from('organization_members').select('organization_id').eq('user_id', signed.data.user.id).eq('role', 'owner');
let fixture, emptyTrip, unassignedTrip;
for (const membership of memberships.data ?? []) {
  const trips = await api.from('trips').select('id,status').eq('organization_id', membership.organization_id).limit(100);
  for (const trip of trips.data ?? []) {
    const locations = await api.from('vehicle_locations').select('id', { count: 'exact', head: true }).eq('organization_id', membership.organization_id).eq('trip_id', trip.id);
    if (locations.count >= 2 && trip.status === 'in_transit') fixture = { organizationId: membership.organization_id, tripId: trip.id };
    if (locations.count === 0 && !emptyTrip) emptyTrip = { organizationId: membership.organization_id, tripId: trip.id };
  }
  if (fixture && emptyTrip) break;
}
if (!fixture || !emptyTrip) throw Error('Location and empty-trip development fixtures required');
const driverApi = createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const driverSignIn = await driverApi.auth.signInWithPassword(users.b);
if (driverSignIn.error) throw Error('Verified driver required');
const ownerTrips = await api.from('trips').select('id').eq('organization_id', fixture.organizationId).limit(100);
for (const trip of ownerTrips.data ?? []) {
  const assigned = await driverApi.rpc('is_assigned_driver', { p_org: fixture.organizationId, p_trip: trip.id });
  if (!assigned.data) { unassignedTrip = trip.id; break; }
}
if (!unassignedTrip) throw Error('Unassigned trip fixture required');
const browser = await chromium.launch({ headless: true });
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
async function login(page, account) {
  page.setDefaultNavigationTimeout(90000);
  await page.goto('/login', { waitUntil: 'domcontentloaded' }); await page.getByLabel('Work email').fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/(dashboard|driver|customer)(\?.*)?$/, { timeout: 30000 });
}
async function switchTo(page, organizationId) {
  await page.getByLabel('Organization').selectOption(organizationId);
  await Promise.all([page.waitForResponse(response => response.request().method() === 'POST'), page.getByRole('button', { name: 'Switch organization' }).click()]);
  await page.goto('/dashboard');
  if (await page.getByLabel('Organization').inputValue() !== organizationId) throw Error('Organization switch did not persist');
}
try {
  const baseURL = process.env.TEST_APP_URL || 'http://localhost:3008';
  const owner = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
  await login(owner, users.a); await switchTo(owner, fixture.organizationId);
  await owner.goto(`/trip-locations/${fixture.tripId}`);
  await owner.getByRole('heading', { name: 'Trip location history' }).waitFor();
  ok(await owner.getByRole('img', { name: /Connected trail of/ }).locator('circle').count() >= 2 && await owner.getByRole('img', { name: /Connected trail of/ }).locator('path').count() === 1, 'mobile browser renders connected real location points');
  ok(await owner.getByLabel('Last reported location').getByText(/Recent|Delayed|Stale/).count() === 1 && await owner.getByText(/2 reports/).count() === 1, 'browser shows last report freshness and history count');
  const overflow = await owner.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok(!overflow, 'location history has no horizontal overflow at mobile width');
  await switchTo(owner, emptyTrip.organizationId);
  await owner.goto(`/trip-locations/${emptyTrip.tripId}`);
  ok(await owner.getByText('No driver-reported location yet.').count() === 1, 'browser shows empty state for trip without locations');
  const driverSwitch = await driverApi.rpc('switch_organization', { p_organization_id: fixture.organizationId });
  if (driverSwitch.error) throw Error('Driver organization fixture unavailable');
  const driver = await browser.newPage({ baseURL });
  await login(driver, users.b);
  await driver.goto(`/trip-locations/${fixture.tripId}`);
  ok(await driver.getByRole('heading', { name: 'Trip location history' }).count() === 1, 'assigned driver can view trip location history');
  await driver.goto(`/trip-locations/${unassignedTrip}`);
  ok(await driver.getByRole('heading', { name: 'Trip location history' }).count() === 0, 'unassigned driver is denied another trip location history');
  console.log(`PASS Phase 8.2 location browser: ${passed} assertions`);
} finally {
  await browser.close();
  await Promise.all([api.auth.signOut({ scope: 'global' }), driverApi.auth.signOut({ scope: 'global' })]);
}
