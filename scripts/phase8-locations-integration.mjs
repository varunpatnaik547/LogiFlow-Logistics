import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
if (!vars.NEXT_PUBLIC_SUPABASE_URL.includes('jltdttjagbyuskofmsfq')) throw Error('Confirmed development project required');
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const make = () => createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const a = make(), b = make(), c = make();
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
try {
  const [sa, sb, sc] = await Promise.all([a.auth.signInWithPassword(users.a), b.auth.signInWithPassword(users.b), c.auth.signInWithPassword(users.c)]);
  if (sa.error || sb.error || sc.error || !sa.data.user?.email_confirmed_at || !sb.data.user?.email_confirmed_at || !sc.data.user?.email_confirmed_at) throw Error('Three verified normal sessions required');
  const ownerMemberships = await a.from('organization_members').select('organization_id').eq('user_id', sa.data.user.id).eq('role', 'owner').eq('status', 'active');
  const driverMemberships = await b.from('organization_members').select('organization_id').eq('user_id', sb.data.user.id).eq('role', 'driver').eq('status', 'active');
  const shared = (driverMemberships.data ?? []).filter(m => ownerMemberships.data?.some(o => o.organization_id === m.organization_id));
  let fixture;
  for (const m of shared) {
    const trips = await b.from('trips').select('id').eq('organization_id', m.organization_id).eq('status', 'in_transit').limit(1);
    if (trips.data?.length) { fixture = { organizationId: m.organization_id, tripId: trips.data[0].id }; break; }
  }
  if (!fixture) throw Error('Shared assigned in-transit development trip required');
  const { organizationId, tripId } = fixture;
  const existing = await b.from('vehicle_locations').select('id').eq('organization_id', organizationId).eq('trip_id', tripId);
  if (existing.error) throw existing.error;
  if (existing.data.length < 2) {
    for (const [latitude, longitude] of [[21.2514, 81.6296], [21.252, 81.63]]) {
      const saved = await b.rpc('record_driver_location', { p_org: organizationId, p_trip: tripId, p_lat: latitude, p_lng: longitude, p_accuracy: 25, p_source: 'manual', p_key: randomUUID() });
      if (saved.error) throw Error(`Could not save development manual location: ${saved.error.code}`);
    }
  }
  const owner = await a.from('vehicle_locations').select('id,latitude,longitude,recorded_at').eq('organization_id', organizationId).eq('trip_id', tripId).order('recorded_at', { ascending: false });
  ok(!owner.error && owner.data.length >= 2, 'owner reads real persisted trip location history');
  const driver = await b.from('vehicle_locations').select('id').eq('organization_id', organizationId).eq('trip_id', tripId);
  ok(!driver.error && driver.data.length === owner.data.length, 'assigned driver reads own trip points');
  const independent = await c.from('vehicle_locations').select('id').eq('organization_id', organizationId).eq('trip_id', tripId);
  ok(!independent.error && independent.data.length === 0, 'independent tenant cannot read trip points');
  const unauthorizedWrite = await c.rpc('record_driver_location', { p_org: organizationId, p_trip: tripId, p_lat: 21.25, p_lng: 81.63, p_accuracy: 25, p_source: 'manual', p_key: randomUUID() });
  ok(Boolean(unauthorizedWrite.error), 'independent tenant cannot report location on foreign trip');
  const directInsert = await c.from('vehicle_locations').insert({ organization_id: organizationId, trip_id: tripId, latitude: 21.25, longitude: 81.63 });
  ok(Boolean(directInsert.error), 'direct unauthorized location insert denied');
  console.log(`PASS Phase 8.2 locations: ${passed} assertions`);
} finally {
  await Promise.all([a.auth.signOut({ scope: 'global' }), b.auth.signOut({ scope: 'global' }), c.auth.signOut({ scope: 'global' })]);
}
