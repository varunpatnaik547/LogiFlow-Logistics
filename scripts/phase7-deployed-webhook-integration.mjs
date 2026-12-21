import fs from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.LOGIFLOW_TEST_WEBHOOK_URL || 'https://logi-flow-logistics.vercel.app/api/billing/razorpay/webhook';
const fixture = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_CANCEL_FIXTURE || '/tmp/logiflow-phase7-cancel-fixture.json', 'utf8'));
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
if (!vars.NEXT_PUBLIC_SUPABASE_URL.includes('jltdttjagbyuskofmsfq') || !process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_') || !process.env.RAZORPAY_WEBHOOK_SECRET) throw Error('Confirmed development/test configuration required');
const eventId = `evt_LOGIFLOW${randomBytes(9).toString('hex')}`;
const body = JSON.stringify({ event: 'subscription.cancelled', created_at: Math.floor(Date.now() / 1000), payload: { subscription: { entity: { id: fixture.subscriptionId, plan_id: fixture.providerPlanId, status: 'cancelled' } } } });
const signature = createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
async function deliver(value) { const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-event-id': eventId, 'x-razorpay-signature': value }, body, signal: AbortSignal.timeout(20_000) }); return { http: response.status, result: await response.json() }; }
const invalid = await deliver('0'.repeat(64));
ok(invalid.http === 401, 'deployed webhook rejects invalid HMAC');
const first = await deliver(signature);
if (first.http !== 200 || first.result.status !== 'processed') console.log(`Signed delivery returned HTTP ${first.http}: ${first.result.error || first.result.status || 'unknown'}`);
ok(first.http === 200 && first.result.status === 'processed', 'deployed webhook commits signed cancellation event');
const replay = await deliver(signature);
ok(replay.http === 200 && replay.result.status === 'duplicate', 'deployed webhook acknowledges identical event once');

const client = () => createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const owner = client(), stranger = client();
for (const [session, user] of [[owner, users.c], [stranger, users.b]]) { const { error } = await session.auth.signInWithPassword(user); if (error) throw Error('Normal test-user sign-in failed'); }
const own = await owner.from('billing_checkout_intents').select('status').eq('id', fixture.intentId).eq('organization_id', fixture.organizationId).single();
ok(!own.error && own.data.status === 'canceled', 'owner reads reconciled cancellation intent');
const foreign = await stranger.from('billing_checkout_intents').select('id').eq('id', fixture.intentId);
ok(!foreign.error && foreign.data.length === 0, 'other tenant cannot read cancellation intent');
await Promise.all([owner.auth.signOut({ scope: 'global' }), stranger.auth.signOut({ scope: 'global' })]);
console.log(`PASS deployed webhook integration: ${passed} assertions`);
