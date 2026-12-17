import fs from 'node:fs';
import { chromium } from '@playwright/test';
const accounts=JSON.parse(fs.readFileSync('/tmp/logiflow-phase1-test-users.json','utf8'));
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({baseURL:'http://127.0.0.1:3000'});
function check(condition,message) { if(!condition) throw new Error(message); console.log('PASS',message); }
async function login(account) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(account.email);
  await page.getByLabel('Password',{exact:true}).fill(account.password);
  await page.getByRole('button',{name:'Sign in'}).click();
  await page.waitForURL('**/dashboard',{timeout:20000});
}
try {
  await page.goto('/dashboard');
  check(new URL(page.url()).pathname==='/login','anonymous dashboard redirects to login');
  await login(accounts.a);
  check((await page.getByRole('heading',{level:1}).innerText()).startsWith('LogiFlow Test A'),'owner sees own dashboard');
  await page.getByRole('button',{name:'Sign out'}).click();
  await page.waitForURL('**/login',{timeout:20000});
  check(new URL(page.url()).pathname==='/login','owner logout returns to login');
  await login(accounts.b);
  await page.getByLabel('Organization').selectOption(accounts.a.organizationId);
  await page.getByRole('button',{name:'Switch organization'}).click();
  await page.waitForURL('**/dashboard',{timeout:20000});
  console.log('after switch heading',await page.getByRole('heading',{level:1}).innerText(),'query',new URL(page.url()).search);
  check((await page.getByRole('heading',{level:1}).innerText()).startsWith('LogiFlow Test A'),'invited member switches to organization A');
  await page.goto('/members');
  await page.waitForURL('**/forbidden',{timeout:20000});
  check(new URL(page.url()).pathname==='/forbidden','booking executive blocked from team page');
  await page.getByLabel('Organization').selectOption(accounts.b.organizationId);
  await page.getByRole('button',{name:'Switch organization'}).click();
  await page.waitForURL('**/dashboard',{timeout:20000});
  check((await page.getByRole('heading',{level:1}).innerText()).startsWith('LogiFlow Test B'),'member switches back to own organization');
} finally {await browser.close();}
