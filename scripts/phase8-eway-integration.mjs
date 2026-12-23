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
  if (sa.error || sb.error || sc.error || !sa.data.user?.email_confirmed_at || !sb.data.user?.email_confirmed_at || !sc.data.user?.email_confirmed_at) throw Error('Three verified normal users required');
  const memberships = await a.from('organization_members').select('organization_id').eq('user_id', sa.data.user.id).eq('role', 'owner').eq('status', 'active');
  let fixture;
  for (const membership of memberships.data ?? []) {
    const lrs = await a.from('lorry_receipts').select('id,trip_booking_id,vehicle_number').eq('organization_id', membership.organization_id).eq('status', 'issued').limit(10);
    for (const lr of lrs.data ?? []) {
      const allocation = await a.from('trip_bookings').select('booking_id,trip_id').eq('organization_id', membership.organization_id).eq('id', lr.trip_booking_id).single();
      const trip = await a.from('trips').select('status').eq('organization_id', membership.organization_id).eq('id', allocation.data?.trip_id ?? '').maybeSingle();
      if (allocation.data && trip.data?.status !== 'cancelled' && /^[A-Za-z0-9 -]{5,20}$/.test(lr.vehicle_number)) {
        fixture = { organizationId: membership.organization_id, bookingId: allocation.data.booking_id, tripId: allocation.data.trip_id, lrId: lr.id, vehicle: lr.vehicle_number }; break;
      }
    }
    if (fixture) break;
  }
  if (!fixture) throw Error('Issued synthetic LR fixture required');
  const today = new Date().toISOString().slice(0, 10);
  const createKey = '6e9c1536-0907-48dc-a467-63bb5ce566e0';
  const base = { p_org: fixture.organizationId, p_booking: fixture.bookingId, p_lr: fixture.lrId, p_trip: fixture.tripId,
    p_document: 'TEST/PHASE8/001', p_date: today, p_vehicle: fixture.vehicle, p_distance: 120, p_key: createKey };
  let record = await a.from('eway_bill_records').select('id,status').eq('organization_id', fixture.organizationId).eq('create_key', createKey).maybeSingle();
  if (record.error) throw record.error;
  if (!record.data) {
    const created = await a.rpc('create_synthetic_eway_draft', base);
    if (created.error) throw created.error;
    record = await a.from('eway_bill_records').select('id,status').eq('id', created.data).single();
  }
  ok(!record.error && Boolean(record.data?.id), 'owner creates linked synthetic e-way draft');
  const draftId = record.data.id;
  const repeat = await a.rpc('create_synthetic_eway_draft', base);
  ok(!repeat.error && repeat.data === draftId, 'same draft idempotency key returns original record');
  const duplicate = await a.rpc('create_synthetic_eway_draft', { ...base, p_key: randomUUID() });
  ok(Boolean(duplicate.error), 'second e-way record for same LR denied');
  const invalidDocument = await a.rpc('create_synthetic_eway_draft', { ...base, p_key: randomUUID(), p_document: 'bad number' });
  ok(Boolean(invalidDocument.error), 'invalid document number rejected');
  const invalidDate = await a.rpc('create_synthetic_eway_draft', { ...base, p_key: randomUUID(), p_date: '2020-01-01' });
  ok(Boolean(invalidDate.error), 'stale document date rejected');
  const wrongVehicle = await a.rpc('create_synthetic_eway_draft', { ...base, p_key: randomUUID(), p_vehicle: 'CG04XX9999' });
  ok(Boolean(wrongVehicle.error), 'vehicle mismatch rejected');
  const wrongBooking = await a.rpc('create_synthetic_eway_draft', { ...base, p_key: randomUUID(), p_booking: randomUUID() });
  ok(Boolean(wrongBooking.error), 'booking, LR and trip mismatch rejected');
  const foreignCreate = await c.rpc('create_synthetic_eway_draft', { ...base, p_key: randomUUID() });
  ok(Boolean(foreignCreate.error), 'independent tenant cannot create draft');
  const driverCreate = await b.rpc('create_synthetic_eway_draft', { ...base, p_key: randomUUID() });
  ok(Boolean(driverCreate.error), 'driver cannot create draft');
  const directInsert = await a.from('eway_bill_records').insert({ organization_id: fixture.organizationId, booking_id: fixture.bookingId, lr_id: fixture.lrId, trip_id: fixture.tripId });
  ok(Boolean(directInsert.error), 'direct e-way record insert denied');
  const foreignRead = await c.from('eway_bill_records').select('id').eq('id', draftId);
  ok(!foreignRead.error && foreignRead.data.length === 0, 'independent tenant cannot read draft');
  const driverRead = await b.from('eway_bill_records').select('id').eq('id', draftId);
  ok(!driverRead.error && driverRead.data.length === 0, 'driver cannot read e-way record');
  const ownEvents = await a.from('eway_bill_events').select('action').eq('organization_id', fixture.organizationId).eq('record_id', draftId);
  ok(!ownEvents.error && ownEvents.data.some(e => e.action === 'draft_created'), 'draft creation has tenant audit event');
  const foreignEvents = await c.from('eway_bill_events').select('id').eq('organization_id', fixture.organizationId).eq('record_id', draftId);
  ok(!foreignEvents.error && foreignEvents.data.length === 0, 'independent tenant cannot read e-way audit');
  const forbiddenRequest = await c.rpc('request_synthetic_eway_action', { p_org: fixture.organizationId, p_record: draftId, p_action: 'generate', p_key: randomUUID() });
  ok(Boolean(forbiddenRequest.error), 'independent tenant cannot request generation');
  const driverRequest = await b.rpc('request_synthetic_eway_action', { p_org: fixture.organizationId, p_record: draftId, p_action: 'generate', p_key: randomUUID() });
  ok(Boolean(driverRequest.error), 'driver cannot request generation');
  const privateMock = await a.rpc('apply_synthetic_eway_result', { p_org: fixture.organizationId, p_record: draftId, p_action: 'generate', p_key: randomUUID(), p_success: true });
  ok(Boolean(privateMock.error), 'normal owner cannot invoke private provider mock');
  console.log(`PASS Phase 8.5 e-way foundation: ${passed} assertions`);
} finally {
  await Promise.all([a.auth.signOut({ scope: 'global' }), b.auth.signOut({ scope: 'global' }), c.auth.signOut({ scope: 'global' })]);
}
