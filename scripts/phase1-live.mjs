import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const config = Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(Boolean).map(line => line.split(/=(.*)/s).slice(0,2)));
const store = '/tmp/logiflow-phase1-test-users.json';
function client() { return createClient(config.NEXT_PUBLIC_SUPABASE_URL,config.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}}); }
function read() { return JSON.parse(fs.readFileSync(store,'utf8')); }
function write(data) { fs.writeFileSync(store,JSON.stringify(data),{mode:0o600}); fs.chmodSync(store,0o600); }
async function loggedIn(account) { const c=client(); const {error}=await c.auth.signInWithPassword({email:account.email,password:account.password}); if(error) throw error; return c; }
function assert(ok,message) { if(!ok) throw new Error(message); console.log('PASS',message); }
const step=process.argv[2];
if (step==='signup') {
  const base=process.env.TEST_BASE_EMAIL;
  if (!base || !base.includes('@gmail.com')) throw new Error('Set TEST_BASE_EMAIL to a Gmail inbox you control');
  if (fs.existsSync(store)) throw new Error('Test credential file already exists; refusing to overwrite');
  const [name,domain]=base.split('@'); const suffix=Date.now().toString(36);
  const accounts={a:{email:`${name}+logiflow-a-${suffix}@${domain}`,password:crypto.randomBytes(24).toString('base64url')},b:{email:`${name}+logiflow-b-${suffix}@${domain}`,password:crypto.randomBytes(24).toString('base64url')}};
  write(accounts);
  for (const [label,account] of Object.entries(accounts)) {
    const {data,error}=await client().auth.signUp({email:account.email,password:account.password,options:{emailRedirectTo:config.NEXT_PUBLIC_APP_URL+'/auth/callback'}});
    console.log(label,'signup',error ? `ERROR ${error.code || error.message}` : data.user?.id ? 'CREATED' : 'NO_USER','session',Boolean(data.session));
    if (error) break;
  }
} else if (step==='status') {
  const accounts=read(); for(const [label,a] of Object.entries(accounts)) console.log(label,a.email);
} else if (step==='signin') {
  const accounts=read(); for(const [label,a] of Object.entries(accounts)) {const {data,error}=await client().auth.signInWithPassword({email:a.email,password:a.password}); console.log(label,'signin',error ? `ERROR ${error.code || error.message}` : 'OK','confirmed',Boolean(data.user?.email_confirmed_at));}
} else if (step==='orgs') {
  const accounts=read();
  for (const label of ['a','b']) {
    const c=await loggedIn(accounts[label]);
    const {data,error}=await c.rpc('create_organization',{p_name:`LogiFlow Test ${label.toUpperCase()} ${Date.now().toString(36)}`,p_phone:'9000000000',p_city:'Raipur',p_state:'Chhattisgarh'});
    if(error) throw error; accounts[label].organizationId=data; console.log(label,'organization created',Boolean(data));
  }
  write(accounts);
} else if (step==='isolation') {
  const a=read(); const clients={a:await loggedIn(a.a),b:await loggedIn(a.b)};
  for (const own of ['a','b']) {
    const other=own==='a'?'b':'a'; const c=clients[own], foreign=a[other].organizationId, mine=a[own].organizationId;
    const {data:ownOrg,error:ownError}=await c.from('organizations').select('id').eq('id',mine);
    if (ownError) console.log('own organization query error',ownError.code,ownError.message); else console.log('own organization row count',ownOrg.length); assert(!ownError && ownOrg.length===1,`${own} sees own organization`);
    for (const table of ['organizations','organization_members','organization_settings','branches','organization_invitations','audit_logs']) {
      const column=table==='organizations'?'id':'organization_id';
      const {data,error}=await c.from(table).select('*').eq(column,foreign);
      assert(!error && data.length===0,`${own} cannot read ${other} ${table}`);
    }
    const inserted=await c.from('branches').insert({organization_id:foreign,name:`Denied ${Date.now()}`}).select();
    assert(Boolean(inserted.error),`${own} cannot create branch in ${other}`);
    const updated=await c.from('organizations').update({name:'Denied'}).eq('id',foreign).select();
    assert(Boolean(updated.error) || updated.data.length===0,`${own} cannot update ${other} organization`);
    const deleted=await c.from('branches').delete().eq('organization_id',foreign).select();
    assert(Boolean(deleted.error) || deleted.data.length===0,`${own} cannot delete ${other} branches`);
    const switched=await c.rpc('switch_organization',{p_organization_id:foreign});
    assert(Boolean(switched.error),`${own} cannot switch to ${other}`);
    const invited=await c.rpc('invite_member',{p_organization_id:foreign,p_email:'nobody@example.invalid',p_role:'accountant'});
    assert(Boolean(invited.error),`${own} cannot invite into ${other}`);
  }
  const anon=client(); const anonCreate=await anon.rpc('create_organization',{p_name:'Denied',p_phone:'9000000000',p_city:'Raipur',p_state:'Chhattisgarh'});
  assert(Boolean(anonCreate.error),'anonymous cannot create organization');
} else if (step==='invite') {
  const a=read(), owner=await loggedIn(a.a), member=await loggedIn(a.b);
  const {data:token,error}=await owner.rpc('invite_member',{p_organization_id:a.a.organizationId,p_email:a.b.email,p_role:'booking_executive'});
  if(error||!token) throw error||new Error('No invitation token');
  const wrong=await member.rpc('accept_invitation',{p_token:token+'wrong'});
  assert(Boolean(wrong.error),'invalid invitation token rejected');
  const accepted=await member.rpc('accept_invitation',{p_token:token});
  assert(!accepted.error && accepted.data===a.a.organizationId,'invitation accepted by matching email');
  const replay=await member.rpc('accept_invitation',{p_token:token});
  assert(Boolean(replay.error),'invitation replay rejected');
  const {data:membership,error:memberError}=await member.from('organization_members').select('role,status').eq('organization_id',a.a.organizationId).single();
  assert(!memberError && membership.role==='booking_executive' && membership.status==='active','member sees own role');
  const blocked=await member.rpc('invite_member',{p_organization_id:a.a.organizationId,p_email:'nobody@example.invalid',p_role:'owner'});
  assert(Boolean(blocked.error),'booking executive cannot elevate role');
  const switchA=await member.rpc('switch_organization',{p_organization_id:a.a.organizationId});
  assert(!switchA.error,'member switches to authorized organization A');
  const switchB=await member.rpc('switch_organization',{p_organization_id:a.b.organizationId});
  assert(!switchB.error,'member switches back to own organization B');
} else if (step==='suspended-check') {
  const a=read(), member=await loggedIn(a.b);
  const visible=await member.from('organizations').select('id').eq('id',a.a.organizationId);
  assert(!visible.error && visible.data.length===0,'suspended member cannot read organization A');
  const membership=await member.from('organization_members').select('role').eq('organization_id',a.a.organizationId);
  assert(!membership.error && membership.data.length===0,'suspended member cannot read own suspended membership');
  const switched=await member.rpc('switch_organization',{p_organization_id:a.a.organizationId});
  assert(Boolean(switched.error),'suspended member cannot switch to organization A');
} else if (step==='role-security') {
  const a=read(), owner=await loggedIn(a.a), member=await loggedIn(a.b);
  const directRole=await member.from('organization_members').update({role:'owner'}).eq('organization_id',a.a.organizationId).select();
  assert(Boolean(directRole.error) || directRole.data.length===0,'member cannot directly elevate own role');
  const ownerRead=await owner.from('organization_members').select('role').eq('organization_id',a.a.organizationId).eq('user_id',(await member.auth.getUser()).data.user.id).single();
  assert(!ownerRead.error && ownerRead.data.role==='booking_executive','role remains booking executive');
  const mismatched=await owner.rpc('invite_member',{p_organization_id:a.a.organizationId,p_email:'unrelated-logiflow-test@example.invalid',p_role:'accountant'});
  if(mismatched.error) throw mismatched.error;
  const wrongEmail=await member.rpc('accept_invitation',{p_token:mismatched.data});
  assert(Boolean(wrongEmail.error),'invitation rejects mismatched account email');
  const profileWrite=await member.from('profiles').update({active_organization_id:a.a.organizationId}).eq('id',(await member.auth.getUser()).data.user.id).select();
  assert(Boolean(profileWrite.error) || profileWrite.data.length===0,'client cannot directly change active organization');
} else if (step==='reset-request') {
  const a=read(); const {error}=await client().auth.resetPasswordForEmail(a.a.email,{redirectTo:config.NEXT_PUBLIC_APP_URL+'/auth/callback?next=/reset-password'});
  if(error) console.log('reset request error',error.code,error.message); assert(!error,'password reset email requested');
} else if (step==='reset-complete') {
  const a=read(), token=process.env.RECOVERY_TOKEN;
  if(!token) throw new Error('RECOVERY_TOKEN missing');
  const c=client(); const {data,error}=await c.auth.verifyOtp({email:a.a.email,token,type:'recovery'});
  assert(!error && Boolean(data.session),'recovery OTP verified');
  const old=a.a.password, replacement=crypto.randomBytes(24).toString('base64url');
  const changed=await c.auth.updateUser({password:replacement}); assert(!changed.error,'password updated');
  const oldLogin=await client().auth.signInWithPassword({email:a.a.email,password:old});
  assert(Boolean(oldLogin.error),'old password rejected');
  const newLogin=await client().auth.signInWithPassword({email:a.a.email,password:replacement});
  assert(!newLogin.error,'new password accepted');
  a.a.password=replacement; write(a);
} else if (step==='logout') {
  const a=read(), c=await loggedIn(a.a); const out=await c.auth.signOut(); assert(!out.error,'logout succeeds'); const u=await c.auth.getUser(); assert(!u.data.user,'logged out session cannot get user');
} else throw new Error('Use signup, status, signin, orgs, isolation, invite, or logout');
