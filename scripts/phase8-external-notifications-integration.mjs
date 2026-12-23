import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
if (!vars.NEXT_PUBLIC_SUPABASE_URL.includes('jltdttjagbyuskofmsfq')) throw Error('Confirmed development project required');
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const make = () => createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const a = make(), b = make(), c = make();
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
async function setPreference(organizationId, userId, channel, enabled) {
  const key = { organization_id: organizationId, user_id: userId, channel };
  const existing = await b.from('external_notification_preferences').select('enabled').match(key).maybeSingle();
  if (existing.error) throw existing.error;
  const result = existing.data
    ? await b.from('external_notification_preferences').update({ enabled, updated_at: new Date().toISOString() }).match(key)
    : await b.from('external_notification_preferences').insert({ ...key, enabled });
  if (result.error) throw result.error;
}
try {
  const [sa, sb, sc] = await Promise.all([a.auth.signInWithPassword(users.a), b.auth.signInWithPassword(users.b), c.auth.signInWithPassword(users.c)]);
  if (sa.error || sb.error || sc.error || !sa.data.user?.email_confirmed_at || !sb.data.user?.email_confirmed_at || !sc.data.user?.email_confirmed_at) throw Error('Three verified normal sessions required');
  const ownerMemberships = await a.from('organization_members').select('organization_id').eq('user_id', sa.data.user.id).eq('role', 'owner').eq('status', 'active');
  const driverMemberships = await b.from('organization_members').select('organization_id').eq('user_id', sb.data.user.id).eq('role', 'driver').eq('status', 'active');
  const shared = ownerMemberships.data?.find(m => driverMemberships.data?.some(d => d.organization_id === m.organization_id));
  if (!shared) throw Error('Shared synthetic organization fixture required');
  const org = shared.organization_id;
  const templates = [];
  for (const channel of ['email', 'sms', 'whatsapp', 'push']) {
    const code = `phase8_synthetic_${channel}`;
    let row = await a.from('external_message_templates').select('id,channel').eq('organization_id', org).eq('channel', channel).eq('code', code).maybeSingle();
    if (row.error) throw row.error;
    if (!row.data) {
      const created = await a.rpc('create_synthetic_message_template', { p_org: org, p_channel: channel, p_code: code, p_subject: 'Synthetic test', p_body: 'Synthetic test message with no customer information.' });
      if (created.error) throw created.error;
      row = await a.from('external_message_templates').select('id,channel').eq('id', created.data).single();
    }
    if (row.error || !row.data) throw Error('Synthetic template unavailable');
    templates.push(row.data);
  }
  ok(templates.length === 4, 'owner manages four synthetic channel templates');
  const foreignTemplates = await c.from('external_message_templates').select('id').eq('organization_id', org);
  ok(!foreignTemplates.error && foreignTemplates.data.length === 0, 'independent tenant cannot read templates');
  const driverTemplates = await b.from('external_message_templates').select('id').eq('organization_id', org);
  ok(!driverTemplates.error && driverTemplates.data.length === 0, 'driver cannot read manager templates');
  const forbiddenCreate = await c.rpc('create_synthetic_message_template', { p_org: org, p_channel: 'email', p_code: 'phase8_foreign', p_subject: 'Synthetic', p_body: 'Synthetic only' });
  ok(Boolean(forbiddenCreate.error), 'independent tenant cannot create template');
  const driverCreate = await b.rpc('create_synthetic_message_template', { p_org: org, p_channel: 'email', p_code: 'phase8_driver', p_subject: 'Synthetic', p_body: 'Synthetic only' });
  ok(Boolean(driverCreate.error), 'driver cannot create template');
  const invalid = await a.rpc('create_synthetic_message_template', { p_org: org, p_channel: 'email', p_code: 'bad code', p_subject: 'Synthetic', p_body: 'Synthetic only' });
  ok(Boolean(invalid.error), 'invalid template code rejected');
  await setPreference(org, sb.data.user.id, 'email', true);
  await setPreference(org, sb.data.user.id, 'sms', false);
  const ownPrefs = await b.from('external_notification_preferences').select('channel,enabled').eq('organization_id', org).eq('user_id', sb.data.user.id);
  ok(!ownPrefs.error && ownPrefs.data.some(p => p.channel === 'email' && p.enabled) && ownPrefs.data.some(p => p.channel === 'sms' && !p.enabled), 'recipient sets own channel preferences');
  const foreignPrefs = await c.from('external_notification_preferences').select('channel').eq('organization_id', org).eq('user_id', sb.data.user.id);
  ok(!foreignPrefs.error && foreignPrefs.data.length === 0, 'independent tenant cannot read recipient preferences');
  const ownerPrefs = await a.from('external_notification_preferences').select('channel').eq('organization_id', org).eq('user_id', sb.data.user.id);
  ok(!ownerPrefs.error && ownerPrefs.data.length === 0, 'owner cannot read another user preference');
  const foreignWrite = await c.from('external_notification_preferences').insert({ organization_id: org, user_id: sb.data.user.id, channel: 'push', enabled: true });
  ok(Boolean(foreignWrite.error), 'independent tenant cannot change recipient preference');
  const forgedQueue = await a.rpc('enqueue_synthetic_delivery', { p_org: org, p_recipient: sb.data.user.id, p_template: templates[0].id, p_key: crypto.randomUUID() });
  ok(Boolean(forgedQueue.error), 'normal owner cannot enqueue private delivery');
  const forgedProcess = await a.rpc('process_synthetic_delivery', { p_job: crypto.randomUUID(), p_result: 'success' });
  ok(Boolean(forgedProcess.error), 'normal owner cannot process private delivery');
  const directInsert = await a.from('external_delivery_jobs').insert({ organization_id: org, recipient_user_id: sb.data.user.id, template_id: templates[0].id, idempotency_key: crypto.randomUUID() });
  ok(Boolean(directInsert.error), 'direct delivery-job insert denied');
  const fixtureKey = '9f35b7b8-d756-4f05-a486-574d43d6e830';
  const job = await a.from('external_delivery_jobs').select('id,status,recipient_user_id').eq('organization_id', org).eq('idempotency_key', fixtureKey).single();
  ok(!job.error && job.data.status === 'mock_delivered' && job.data.recipient_user_id === sb.data.user.id, 'owner sees only synthetic mock-delivered job');
  const audit = await a.from('external_delivery_attempts').select('outcome').eq('organization_id', org).eq('job_id', job.data.id);
  ok(!audit.error && audit.data.length === 1 && audit.data[0].outcome === 'mock_delivered', 'owner sees synthetic delivery audit');
  const foreignJob = await c.from('external_delivery_jobs').select('id').eq('id', job.data.id);
  ok(!foreignJob.error && foreignJob.data.length === 0, 'independent tenant cannot read delivery job');
  const foreignAudit = await c.from('external_delivery_attempts').select('id').eq('organization_id', org).eq('job_id', job.data.id);
  ok(!foreignAudit.error && foreignAudit.data.length === 0, 'independent tenant cannot read delivery audit');
  const driverJob = await b.from('external_delivery_jobs').select('id').eq('id', job.data.id);
  ok(!driverJob.error && driverJob.data.length === 0, 'recipient cannot read private manager queue');
  console.log(`PASS Phase 8.4 external foundation: ${passed} assertions`);
} finally {
  await Promise.all([a.auth.signOut({ scope: 'global' }), b.auth.signOut({ scope: 'global' }), c.auth.signOut({ scope: 'global' })]);
}
