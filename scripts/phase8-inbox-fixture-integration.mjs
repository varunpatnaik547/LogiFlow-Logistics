import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const vars = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(line => line.includes('=')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1)]; }));
if (!vars.NEXT_PUBLIC_SUPABASE_URL.includes('jltdttjagbyuskofmsfq')) throw Error('Confirmed development project required');
const users = JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE || '/home/varun/logiflow-phase6-test-users.json', 'utf8'));
const make = () => createClient(vars.NEXT_PUBLIC_SUPABASE_URL, vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const a = make(), c = make();
let passed = 0;
function ok(value, label) { if (!value) throw Error(label); passed++; console.log('PASS', label); }
try {
  const sa = await a.auth.signInWithPassword(users.a), sc = await c.auth.signInWithPassword(users.c);
  if (sa.error || sc.error || !sa.data.user?.email_confirmed_at || !sc.data.user?.email_confirmed_at) throw Error('Verified normal users required');
  const own = await a.from('notifications').select('id,organization_id,user_id,read_at,target_path').eq('title', 'Phase 8 test trip update').limit(1).single();
  ok(!own.error && own.data.user_id === sa.data.user.id, 'owner reads persisted development notification');
  const foreign = await c.from('notifications').select('id').eq('id', own.data.id);
  ok(!foreign.error && foreign.data.length === 0, 'independent tenant cannot read persisted notification');
  const forgedRead = await c.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', own.data.id).select('id');
  ok(!forgedRead.error && forgedRead.data.length === 0, 'independent tenant cannot mark notification read');
  const marked = await a.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', own.data.id).eq('organization_id', own.data.organization_id).eq('user_id', sa.data.user.id).select('read_at').single();
  ok(!marked.error && Boolean(marked.data.read_at), 'owner marks own notification read');
  const after = await a.from('notifications').select('read_at').eq('id', own.data.id).single();
  ok(!after.error && Boolean(after.data.read_at), 'mark-read persisted');
  console.log(`PASS Phase 8 persisted inbox: ${passed} assertions`);
} finally {
  await Promise.all([a.auth.signOut({ scope: 'global' }), c.auth.signOut({ scope: 'global' })]);
}
