import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
if (!vars.NEXT_PUBLIC_SUPABASE_URL.includes('jltdttjagbyuskofmsfq')) throw Error('Confirmed development project required');
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const make = () => createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const a = make(), b = make(), c = make();
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
async function preference(organizationId, userId, enabled) {
  const key = { organization_id: organizationId, user_id: userId, kind: 'trip_status' };
  const current = await a.from('notification_preferences').select('kind').match(key).maybeSingle();
  if (current.error) throw current.error;
  const result = current.data ? await a.from('notification_preferences').update({ enabled, updated_at: new Date().toISOString() }).match(key)
    : await a.from('notification_preferences').insert({ ...key, enabled });
  if (result.error) throw result.error;
}
try {
  const [sa, sb, sc] = await Promise.all([a.auth.signInWithPassword(users.a), b.auth.signInWithPassword(users.b), c.auth.signInWithPassword(users.c)]);
  if (sa.error || sb.error || sc.error || !sa.data.user?.email_confirmed_at || !sb.data.user?.email_confirmed_at || !sc.data.user?.email_confirmed_at) throw Error('Three verified normal users required');
  const ownerMemberships = await a.from('organization_members').select('organization_id').eq('user_id', sa.data.user.id).eq('role', 'owner').eq('status', 'active');
  const driverMemberships = await b.from('organization_members').select('organization_id').eq('user_id', sb.data.user.id).eq('role', 'driver').eq('status', 'active');
  const shared = (driverMemberships.data ?? []).filter(m => ownerMemberships.data?.some(o => o.organization_id === m.organization_id));
  let fixture;
  for (const m of shared) {
    const trips = await b.from('trips').select('id').eq('organization_id', m.organization_id).eq('status', 'loading').limit(1);
    if (trips.data?.length) { fixture = { organizationId: m.organization_id, tripId: trips.data[0].id }; break; }
  }
  if (!fixture) throw Error('Shared disposable assigned loading trip required');
  const { organizationId, tripId } = fixture;
  await preference(organizationId, sa.data.user.id, false);
  const first = await b.rpc('driver_transition_trip', { p_org: organizationId, p_trip: tripId, p_next: 'dispatched', p_note: 'Phase 8 queue preference test' });
  if (first.error) throw Error(`Driver transition failed: ${first.error.code}`);
  const dispatched = await a.from('trip_events').select('id').eq('organization_id', organizationId).eq('trip_id', tripId).eq('to_status', 'dispatched').order('created_at', { ascending: false }).limit(1).single();
  ok(!dispatched.error, 'normal driver generated real dispatched event');
  const suppressed = await a.from('notifications').select('id').eq('organization_id', organizationId).eq('source_event_id', dispatched.data.id).eq('user_id', sa.data.user.id);
  ok(!suppressed.error && suppressed.data.length === 0, 'disabled owner preference suppresses delivery');
  await preference(organizationId, sa.data.user.id, true);
  const second = await b.rpc('driver_transition_trip', { p_org: organizationId, p_trip: tripId, p_next: 'in_transit', p_note: 'Phase 8 queue delivery test' });
  if (second.error) throw Error(`Driver transition failed: ${second.error.code}`);
  const transit = await a.from('trip_events').select('id').eq('organization_id', organizationId).eq('trip_id', tripId).eq('to_status', 'in_transit').order('created_at', { ascending: false }).limit(1).single();
  ok(!transit.error, 'normal driver generated real in-transit event');
  const delivered = await a.from('notifications').select('id,body,target_path').eq('organization_id', organizationId).eq('source_event_id', transit.data.id).eq('user_id', sa.data.user.id);
  ok(!delivered.error && delivered.data.length === 1 && delivered.data[0].target_path === `/trips/${tripId}`, 'queue automatically delivered one persistent owner notification');
  const driverView = await b.from('notifications').select('id').eq('organization_id', organizationId).eq('source_event_id', transit.data.id);
  ok(!driverView.error && driverView.data.length === 0, 'driver actor cannot read owner notification');
  const otherView = await c.from('notifications').select('id').eq('organization_id', organizationId).eq('source_event_id', transit.data.id);
  ok(!otherView.error && otherView.data.length === 0, 'independent tenant cannot read owner notification');
  const forged = await c.from('notification_jobs').select('id').eq('organization_id', organizationId);
  ok(Boolean(forged.error), 'normal session cannot inspect private delivery queue');
  console.log(`PASS Phase 8 actual transition: ${passed} assertions`);
} finally {
  await Promise.all([a.auth.signOut({ scope: 'global' }), b.auth.signOut({ scope: 'global' }), c.auth.signOut({ scope: 'global' })]);
}
