import fs from 'node:fs';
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
  if (sa.error || sb.error || sc.error || !sa.data.user?.email_confirmed_at || !sb.data.user?.email_confirmed_at || !sc.data.user?.email_confirmed_at) throw Error('Three verified normal users required');
  const ownerMemberships = await a.from('organization_members').select('organization_id').eq('user_id', sa.data.user.id).eq('role', 'owner').eq('status', 'active');
  let fixture;
  for (const m of ownerMemberships.data ?? []) {
    const vehicle = await a.from('vehicles').select('id').eq('organization_id', m.organization_id).neq('status', 'inactive').limit(1).maybeSingle();
    if (vehicle.data) { fixture = { organizationId: m.organization_id, vehicleId: vehicle.data.id }; break; }
  }
  if (!fixture) throw Error('Owner development vehicle fixture required');
  const reference = 'PHASE8_SYNTHETIC_A';
  let mapped = await a.from('gps_devices').select('id,organization_id,vehicle_id').eq('organization_id', fixture.organizationId).eq('device_reference', reference).maybeSingle();
  if (mapped.error) throw mapped.error;
  if (!mapped.data) {
    const created = await a.rpc('map_gps_device', { p_org: fixture.organizationId, p_vehicle: fixture.vehicleId, p_reference: reference });
    if (created.error) throw created.error;
    mapped = await a.from('gps_devices').select('id,organization_id,vehicle_id').eq('id', created.data).single();
  }
  ok(!mapped.error && mapped.data?.organization_id === fixture.organizationId, 'authorized owner maps synthetic device to own vehicle');
  const mappingAudit = await a.from('audit_logs').select('id').eq('organization_id', fixture.organizationId).eq('entity_id', mapped.data.id).eq('action', 'gps.device_mapped');
  ok(!mappingAudit.error && mappingAudit.data.length === 1, 'authorized mapping has tenant audit history');
  const foreignRead = await c.from('gps_devices').select('id').eq('id', mapped.data.id);
  ok(!foreignRead.error && foreignRead.data.length === 0, 'independent tenant cannot read device mapping');
  const foreignMappingAudit = await c.from('audit_logs').select('id').eq('organization_id', fixture.organizationId).eq('entity_id', mapped.data.id);
  ok(!foreignMappingAudit.error && foreignMappingAudit.data.length === 0, 'independent tenant cannot read mapping audit');
  const foreignMap = await c.rpc('map_gps_device', { p_org: fixture.organizationId, p_vehicle: fixture.vehicleId, p_reference: 'PHASE8_FOREIGN_C' });
  ok(Boolean(foreignMap.error), 'independent tenant cannot map foreign vehicle');
  const driverMap = await b.rpc('map_gps_device', { p_org: fixture.organizationId, p_vehicle: fixture.vehicleId, p_reference: 'PHASE8_DRIVER_B' });
  ok(Boolean(driverMap.error), 'driver cannot manage GPS device mapping');
  const directInsert = await a.from('gps_devices').insert({ organization_id: fixture.organizationId, vehicle_id: fixture.vehicleId, device_reference: 'PHASE8_BYPASS_A', created_by: sa.data.user.id });
  ok(Boolean(directInsert.error), 'direct mapping insert is denied');
  const privateIngest = await a.rpc('ingest_gps_event', { p_org: fixture.organizationId, p_device: mapped.data.id, p_key: crypto.randomUUID(), p_lat: 21.25, p_lng: 81.63, p_observed: new Date().toISOString() });
  ok(Boolean(privateIngest.error), 'normal owner cannot invoke private ingestion function');
  const eventKey = '5bb9f709-63a9-4b41-b8e3-4f3343ae2310';
  const accepted = await a.from('gps_ingestion_events').select('id,vehicle_id').eq('organization_id', fixture.organizationId).eq('device_id', mapped.data.id).eq('event_key', eventKey).single();
  ok(!accepted.error && accepted.data.vehicle_id === mapped.data.vehicle_id, 'owner reads accepted synthetic event mapped to tenant vehicle');
  const attempts = await a.from('gps_ingestion_attempts').select('outcome').eq('organization_id', fixture.organizationId).eq('event_key', eventKey);
  ok(!attempts.error && attempts.data.some(x => x.outcome === 'accepted') && attempts.data.some(x => x.outcome === 'duplicate'), 'owner reads append-only accepted and replay audit');
  const foreignEvent = await c.from('gps_ingestion_events').select('id').eq('id', accepted.data.id);
  ok(!foreignEvent.error && foreignEvent.data.length === 0, 'independent tenant cannot read GPS event');
  const foreignAudit = await c.from('gps_ingestion_attempts').select('id').eq('organization_id', fixture.organizationId).eq('event_key', eventKey);
  ok(!foreignAudit.error && foreignAudit.data.length === 0, 'independent tenant cannot read ingestion audit');
  const driverEvent = await b.from('gps_ingestion_events').select('id').eq('id', accepted.data.id);
  ok(!driverEvent.error && driverEvent.data.length === 0, 'driver cannot read private provider event');
  const forgedEvent = await a.from('gps_ingestion_events').insert({ organization_id: fixture.organizationId, device_id: mapped.data.id, vehicle_id: mapped.data.vehicle_id, event_key: crypto.randomUUID(), latitude: 21.25, longitude: 81.63, observed_at: new Date().toISOString() });
  ok(Boolean(forgedEvent.error), 'normal owner cannot forge provider event');
  console.log(`PASS Phase 8.3 mapping: ${passed} assertions`);
} finally {
  await Promise.all([a.auth.signOut({ scope: 'global' }), b.auth.signOut({ scope: 'global' }), c.auth.signOut({ scope: 'global' })]);
}
