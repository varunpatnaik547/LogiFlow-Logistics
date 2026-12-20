import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const client = () => createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const a = client(), b = client(), c = client(), anon = client();
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
for (const [session, key] of [[a, 'a'], [b, 'b'], [c, 'c']]) {
  const { data, error } = await session.auth.signInWithPassword(users[key]);
  if (error || !data.user?.email_confirmed_at) throw Error(`Verified account ${key.toUpperCase()} required`);
}
const { data: aUser } = await a.auth.getUser(), { data: cUser } = await c.auth.getUser();
const { data: aOwners, error: aError } = await a.from('organization_members').select('organization_id').eq('user_id', aUser.user.id).eq('role', 'owner').eq('status', 'active').limit(20);
const { data: cOwners, error: cError } = await c.from('organization_members').select('organization_id').eq('user_id', cUser.user.id).eq('role', 'owner').eq('status', 'active').limit(20);
if (aError || cError || !aOwners?.length || !cOwners?.length) throw Error('Two owner organizations required');
const orgA = aOwners[0].organization_id, orgC = cOwners.find(row => row.organization_id !== orgA)?.organization_id;
if (!orgC) throw Error('Independent owner organization required');
const { data: plans, error: planError } = await a.from('saas_plans').select('code,monthly_price_paise,max_members');
ok(!planError && plans.length === 1 && plans[0].code === 'trial' && plans[0].monthly_price_paise === 0, 'published trial catalog has no invented paid prices');
const { data: own, error: ownError } = await a.rpc('organization_entitlements', { p_organization_id: orgA });
ok(!ownError && own.length === 1 && own[0].plan_code === 'trial' && own[0].subscription_status === 'trialing' && own[0].current_members >= 1, 'owner reads backfilled trial and live usage');
const { data: other, error: otherError } = await c.rpc('organization_entitlements', { p_organization_id: orgC });
ok(!otherError && other.length === 1 && other[0].plan_code === 'trial', 'independent owner reads own trial');
const cross = await c.rpc('organization_entitlements', { p_organization_id: orgA });
ok(cross.error?.code === '42501', 'independent owner cannot call foreign entitlement RPC');
const customer = await b.rpc('organization_entitlements', { p_organization_id: orgA });
ok(customer.error?.code === '42501', 'nonowner cannot call owner entitlement RPC');
const directCross = await c.from('organization_subscriptions').select('organization_id').eq('organization_id', orgA);
ok(!directCross.error && directCross.data.length === 0, 'subscription RLS hides foreign tenant');
const directCustomer = await b.from('organization_subscriptions').select('organization_id').eq('organization_id', orgA);
ok(!directCustomer.error && directCustomer.data.length === 0, 'subscription RLS hides owner data from customer');
const directWrite = await a.from('organization_subscriptions').update({ status: 'active' }).eq('organization_id', orgA).select('organization_id');
ok(Boolean(directWrite.error), 'owner cannot activate subscription through direct API');
const anonRead = await anon.from('organization_subscriptions').select('organization_id');
ok(Boolean(anonRead.error), 'anonymous subscription table read denied');
console.log(`PASS Phase 7 foundation integration: ${passed} assertions`);
