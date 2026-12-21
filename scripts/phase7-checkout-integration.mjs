import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const make = () => createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) } });
const a = make(), b = make(), c = make();
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
async function rpc(client, name, args) { const { data, error } = await client.rpc(name, args); if (error) throw Error(`${name}: ${error.code} ${error.message}`); return data; }
for (const [client, user] of [[a, users.a], [b, users.b], [c, users.c]]) { const { data, error } = await client.auth.signInWithPassword(user); if (error || !data.user?.email_confirmed_at) throw Error('Three verified normal users required'); }
const marker = crypto.randomBytes(4).toString('hex');
const orgA = await rpc(a, 'create_organization', { p_name: `Phase7 Checkout A ${marker}`, p_phone: '9876543210', p_city: 'Raipur', p_state: 'Chhattisgarh' });
const orgC = await rpc(c, 'create_organization', { p_name: `Phase7 Checkout C ${marker}`, p_phone: '9876543211', p_city: 'Bhilai', p_state: 'Chhattisgarh' });
const requestKey = crypto.randomUUID();
const intent = await rpc(a, 'begin_billing_checkout', { p_org: orgA, p_plan: 'starter', p_request_key: requestKey });
ok(/^[0-9a-f-]{36}$/.test(intent), 'owner starts checkout for own organization');
const replay = await rpc(a, 'begin_billing_checkout', { p_org: orgA, p_plan: 'starter', p_request_key: requestKey });
ok(replay === intent, 'same checkout request key is idempotent');
const competing = await a.rpc('begin_billing_checkout', { p_org: orgA, p_plan: 'growth', p_request_key: crypto.randomUUID() });
ok(Boolean(competing.error), 'second open checkout intent is rejected');
const wrongOwner = await c.rpc('begin_billing_checkout', { p_org: orgA, p_plan: 'starter', p_request_key: crypto.randomUUID() });
ok(wrongOwner.error?.code === '42501', 'independent owner cannot start foreign checkout');
const nonOwner = await b.rpc('begin_billing_checkout', { p_org: orgA, p_plan: 'starter', p_request_key: crypto.randomUUID() });
ok(nonOwner.error?.code === '42501', 'unlinked user cannot start checkout');
const foreignRead = await c.from('billing_checkout_intents').select('id').eq('id', intent);
ok(!foreignRead.error && foreignRead.data.length === 0, 'checkout intent RLS hides foreign tenant');
const ownerRead = await a.from('billing_checkout_intents').select('plan_code,status,provider_subscription_id').eq('id', intent).single();
ok(!ownerRead.error && ownerRead.data.plan_code === 'starter' && ownerRead.data.status === 'pending' && ownerRead.data.provider_subscription_id === null, 'owner reads only unbound pending intent');
const directBind = await a.from('billing_checkout_intents').update({ provider_subscription_id: 'sub_FAKE123456' }).eq('id', intent).select('id');
ok(Boolean(directBind.error), 'owner cannot bind provider subscription through direct API');
const deniedRpc = await a.rpc('bind_billing_provider_subscription', { p_intent: intent, p_provider_plan: 'plan_FAKE123456', p_provider_subscription: 'sub_FAKE123456' });
ok(Boolean(deniedRpc.error), 'authenticated owner cannot execute service-role bind RPC');
const deniedReconcile = await a.rpc('reconcile_razorpay_webhook', { p_event_id: 'evt_FORGED1234', p_payload_sha256: 'a'.repeat(64), p_event_type: 'subscription.activated', p_subscription_id: 'sub_FAKE123456', p_plan_id: 'plan_FAKE123456', p_payment_id: null, p_refund_id: null, p_amount_paise: null, p_currency: null, p_period_start: new Date().toISOString(), p_period_end: new Date(Date.now() + 86400000).toISOString(), p_occurred_at: new Date().toISOString() });
ok(Boolean(deniedReconcile.error), 'authenticated owner cannot forge signed webhook reconciliation');
const deniedRefund = await c.rpc('platform_begin_refund', { p_payment_id: 'pay_FAKE123456', p_amount_paise: 100, p_key: crypto.randomUUID() });
ok(deniedRefund.error?.code === '42501', 'independent owner cannot request SaaS refunds');
const ownC = await rpc(c, 'begin_billing_checkout', { p_org: orgC, p_plan: 'growth', p_request_key: crypto.randomUUID() });
ok(Boolean(ownC) && ownC !== intent, 'independent owner has separate checkout namespace');
console.log(`PASS Phase 7 checkout integration: ${passed} assertions`);
