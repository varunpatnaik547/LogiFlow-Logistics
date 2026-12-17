import fs from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
const accountsPath='/tmp/logiflow-phase1-test-users.json';
const statePath='/tmp/logiflow-phase1-reset-state.json';
const accounts=JSON.parse(fs.readFileSync(accountsPath,'utf8'));
const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(Boolean).map(line=>line.split(/=(.*)/s).slice(0,2)));
const step=process.argv[2];
const browser=await chromium.launch({headless:true});
try {
  if(step==='request') {
    const context=await browser.newContext({baseURL:env.NEXT_PUBLIC_APP_URL});
    const page=await context.newPage();
    await page.goto('/forgot-password');
    await page.getByLabel('Work email').fill(accounts.a.email);
    await page.getByRole('button',{name:'Send reset link'}).click();
    await page.waitForURL(/forgot-password\?(sent|error)=/,{timeout:20000});
    const url=new URL(page.url());
    if(url.searchParams.get('sent')!=='1') throw new Error(`Reset request failed: ${url.searchParams.get('error')||'unknown'}`);
    await context.storageState({path:statePath}); fs.chmodSync(statePath,0o600);
    console.log('PASS password reset form accepted request; browser recovery state saved');
    await context.close();
  } else if(step==='complete') {
    const b64=process.env.RECOVERY_URL_B64;
    if(!b64) throw new Error('RECOVERY_URL_B64 is required');
    const link=Buffer.from(b64,'base64').toString('utf8');
    const parsed=new URL(link);
    if(parsed.hostname!==new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname || parsed.pathname!=='/auth/v1/verify') throw new Error('Unexpected recovery link host or path');
    const context=await browser.newContext({baseURL:env.NEXT_PUBLIC_APP_URL,storageState:statePath});
    const page=await context.newPage();
    await page.goto(link,{waitUntil:'domcontentloaded',timeout:30000});
    await page.waitForURL('**/reset-password',{timeout:30000});
    console.log('PASS recovery link exchanged through app callback');
    const replacement=crypto.randomBytes(24).toString('base64url');
    await page.getByLabel('New password').fill(replacement);
    await page.getByRole('button',{name:'Update password'}).click();
    await page.waitForURL('**/dashboard',{timeout:30000});
    console.log('PASS reset form updated password and opened dashboard');
    const client=()=>createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
    const old=await client().auth.signInWithPassword({email:accounts.a.email,password:accounts.a.password});
    if(!old.error) throw new Error('Old password still accepted');
    const fresh=await client().auth.signInWithPassword({email:accounts.a.email,password:replacement});
    if(fresh.error) throw new Error('New password rejected');
    console.log('PASS old password rejected and new password accepted');
    accounts.a.password=replacement;fs.writeFileSync(accountsPath,JSON.stringify(accounts),{mode:0o600});fs.chmodSync(accountsPath,0o600);
    await context.close();
  } else throw new Error('Use request or complete');
} finally {await browser.close();}
