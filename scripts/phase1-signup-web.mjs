import fs from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from '@playwright/test';
const accountsPath='/tmp/logiflow-phase1-test-users.json';
const statePath='/tmp/logiflow-phase1-signup-state.json';
const accounts=JSON.parse(fs.readFileSync(accountsPath,'utf8'));
const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(Boolean).map(line=>line.split(/=(.*)/s).slice(0,2)));
const step=process.argv[2];
const browser=await chromium.launch({headless:true});
try {
  if(step==='request') {
    if(accounts.c) throw new Error('Registration test account already exists');
    const base=process.env.TEST_BASE_EMAIL;
    if(!base || !base.endsWith('@gmail.com')) throw new Error('Set TEST_BASE_EMAIL to a connected Gmail inbox');
    const [name,domain]=base.split('@');
    const c={email:`${name}+logiflow-c-${Date.now().toString(36)}@${domain}`,password:crypto.randomBytes(24).toString('base64url')};
    accounts.c=c;fs.writeFileSync(accountsPath,JSON.stringify(accounts),{mode:0o600});fs.chmodSync(accountsPath,0o600);
    const context=await browser.newContext({baseURL:env.NEXT_PUBLIC_APP_URL});const page=await context.newPage();
    await page.goto('/register');await page.getByLabel('Work email').fill(c.email);await page.getByLabel('Password (at least 12 characters)').fill(c.password);
    await page.getByRole('button',{name:'Create account'}).click();await page.waitForURL('**/verify-email',{timeout:20000});
    await context.storageState({path:statePath});fs.chmodSync(statePath,0o600);
    console.log('PASS registration form accepted test account; alias',c.email);
    await context.close();
  } else if(step==='complete') {
    const b64=process.env.CONFIRM_URL_B64;
    if(!b64) throw new Error('CONFIRM_URL_B64 is required');
    const link=Buffer.from(b64,'base64').toString('utf8');const parsed=new URL(link);
    if(parsed.hostname!==new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname || parsed.pathname!=='/auth/v1/verify') throw new Error('Unexpected confirmation URL');
    const context=await browser.newContext({baseURL:env.NEXT_PUBLIC_APP_URL,storageState:statePath});const page=await context.newPage();
    await page.goto(link,{waitUntil:'domcontentloaded',timeout:30000});
    await page.waitForURL('**/onboarding',{timeout:30000});
    console.log('PASS email verification link exchanged through app callback and reached onboarding');
    await context.close();
  } else throw new Error('Use request or complete');
} finally {await browser.close();}
