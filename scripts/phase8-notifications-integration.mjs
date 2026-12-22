import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
if (!vars.NEXT_PUBLIC_SUPABASE_URL.includes('jltdttjagbyuskofmsfq')) throw Error('Confirmed development project required');
const make = () => createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const a = make(), c = make();
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
async function savePreference(client, organizationId, userId) {
  const existing = await client.from('notification_preferences').select('kind').eq('organization_id', organizationId).eq('user_id', userId).eq('kind', 'trip_status').maybeSingle();
  if (existing.error) return existing;
  return existing.data
    ? client.from('notification_preferences').update({ enabled: true, updated_at: new Date().toISOString() }).eq('organization_id', organizationId).eq('user_id', userId).eq('kind', 'trip_status').select('enabled').single()
    : client.from('notification_preferences').insert({ organization_id: organizationId, user_id: userId, kind: 'trip_status', enabled: true }).select('enabled').single();
}
try {
  const sa = await a.auth.signInWithPassword(users.a), sc = await c.auth.signInWithPassword(users.c);
  if (sa.error || sc.error || !sa.data.user?.email_confirmed_at || !sc.data.user?.email_confirmed_at) throw Error('Verified normal users required');
  const pa = await a.from('profiles').select('active_organization_id').eq('id', sa.data.user.id).single();
  const pc = await c.from('profiles').select('active_organization_id').eq('id', sc.data.user.id).single();
  const orgA = pa.data?.active_organization_id, orgC = pc.data?.active_organization_id;
  if (!orgA || !orgC || orgA === orgC) throw Error('Two independent organizations required');
  const own = await savePreference(a, orgA, sa.data.user.id);
  ok(!own.error && own.data.enabled, 'owner saves own tenant notification preference');
  const off = await a.from('notification_preferences').update({ enabled: false, updated_at: new Date().toISOString() }).eq('organization_id', orgA).eq('user_id', sa.data.user.id).eq('kind', 'trip_status').select('enabled').single();
  ok(!off.error && off.data.enabled === false, 'owner can disable own trip notifications');
  const foreignRead = await c.from('notification_preferences').select('kind').eq('organization_id', orgA).eq('user_id', sa.data.user.id);
  ok(!foreignRead.error && foreignRead.data.length === 0, 'independent tenant cannot read preference');
  const foreignWrite = await c.from('notification_preferences').insert({ organization_id: orgA, user_id: sa.data.user.id, kind: 'trip_status', enabled: false });
  ok(Boolean(foreignWrite.error), 'independent tenant cannot change preference');
  const foreignUpdate = await c.from('notification_preferences').update({ enabled: true }).eq('organization_id', orgA).eq('user_id', sa.data.user.id).eq('kind', 'trip_status').select('enabled');
  ok(!foreignUpdate.error && foreignUpdate.data.length === 0, 'independent tenant cannot update preference');
  const restore = await savePreference(a, orgA, sa.data.user.id);
  ok(!restore.error && restore.data.enabled, 'owner can reenable own trip notifications');
  const otherOwn = await savePreference(c, orgC, sc.data.user.id);
  ok(!otherOwn.error && otherOwn.data.enabled, 'independent tenant has its own preference');
  const directNotification = await a.from('notifications').insert({ organization_id: orgA, user_id: sa.data.user.id, kind: 'trip_status', source_event_id: crypto.randomUUID(), title: 'Forged', body: 'Forged', target_path: `/trips/${crypto.randomUUID()}` });
  ok(Boolean(directNotification.error), 'normal owner cannot forge a notification');
  console.log(`PASS Phase 8 notification foundation: ${passed} assertions`);
} finally {
  await Promise.all([a.auth.signOut({ scope: 'global' }), c.auth.signOut({ scope: 'global' })]);
}
