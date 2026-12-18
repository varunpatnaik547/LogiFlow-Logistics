// One-off credential rotation for the two disposable Phase 3 test accounts.
// Execute locally against the confirmed development project only.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const source = '/tmp/logiflow-phase3-test-users.json';
const projectHost = 'jltdttjagbyuskofmsfq.supabase.co';
const accounts = ['a', 'b'];
const fail = (stage, error) => {
  // Never print request payloads, JWTs, passwords, or exception messages.
  const code = String(error?.code || error?.status || 'unknown').replace(/[^\w-]/g, '').slice(0, 80);
  console.error(`BLOCKED ${stage}: ${code}`);
  process.exitCode = 1;
};

async function main() {
  const stat = fs.lstatSync(source);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid()) {
    throw new Error('unsafe_credentials_file');
  }
  const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)
    .filter(line => line.includes('='))
    .map(line => { const index = line.indexOf('='); return [line.slice(0, index), line.slice(index + 1)]; }));
  if (new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname !== projectHost) throw new Error('wrong_development_project');
  const previous = JSON.parse(fs.readFileSync(source, 'utf8'));
  if (accounts.some(key => typeof previous[key]?.email !== 'string' || typeof previous[key]?.password !== 'string') ||
      previous.a.email.toLowerCase() === previous.b.email.toLowerCase()) throw new Error('two_distinct_test_users_required');

  const client = () => createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const sessions = {};
  const ids = {};
  // Authenticate both users before modifying either account.
  for (const key of accounts) {
    sessions[key] = client();
    const login = await sessions[key].auth.signInWithPassword(previous[key]);
    if (login.error || !login.data?.user?.email_confirmed_at ||
        login.data.user.email?.toLowerCase() !== previous[key].email.toLowerCase()) {
      fail(`test account ${key.toUpperCase()} authentication`, login.error);
      return;
    }
    ids[key] = login.data.user.id;
    console.log(`PASS test account ${key.toUpperCase()} authenticated`);
  }
  if (ids.a === ids.b) throw new Error('two_distinct_user_ids_required');

  // Save recovery credentials first, with exclusive creation and owner-only access.
  const directory = fs.mkdtempSync('/tmp/logiflow-rotated-');
  fs.chmodSync(directory, 0o700);
  const recovery = path.join(directory, 'test-users.json');
  const next = Object.fromEntries(accounts.map(key => [key, {
    email: previous[key].email,
    password: `Aa9!${crypto.randomBytes(24).toString('base64url')}`,
  }]));
  fs.writeFileSync(recovery, JSON.stringify(next, null, 2), { mode: 0o600, flag: 'wx' });
  console.log(`Private recovery file: ${recovery}`);

  let verified = 0;
  for (const key of accounts) {
    const label = `account ${key.toUpperCase()}`;
    const changed = await sessions[key].auth.updateUser({ password: next[key].password });
    if (changed.error) { fail(`${label} password update`, changed.error); continue; }
    console.log(`PASS ${label} password updated`);
    const fresh = client();
    const login = await fresh.auth.signInWithPassword(next[key]);
    if (login.error || login.data?.user?.id !== ids[key]) { fail(`${label} new password verification`, login.error); continue; }
    console.log(`PASS ${label} new password verified`);

    const prior = client();
    const oldLogin = await prior.auth.signInWithPassword(previous[key]);
    const oldRejected = oldLogin.error?.code === 'invalid_credentials';
    if (!oldLogin.error) await prior.auth.signOut({ scope: 'global' });
    const logout = await fresh.auth.signOut({ scope: 'global' });
    if (logout.error) fail(`${label} global sign-out`, logout.error);
    else console.log(`PASS ${label} refresh sessions revoked`);
    if (!oldRejected) fail(`${label} old password rejection not confirmed`, oldLogin.error);
    else console.log(`PASS ${label} old password rejected`);
    if (!logout.error && oldRejected) verified++;
  }
  if (verified === accounts.length) {
    fs.unlinkSync(source);
    console.log('PASS both passwords rotated, verified, sessions revoked, and old credential file removed');
  } else {
    console.log('INCOMPLETE: retain the private recovery file and resolve the failed account before retrying.');
    process.exitCode = 1;
  }
}

main().catch(error => fail('rotation', error));
