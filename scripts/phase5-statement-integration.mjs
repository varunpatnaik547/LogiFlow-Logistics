import fs from 'node:fs';
import {createClient} from '@supabase/supabase-js';

const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase4-test-users.json','utf8'));
const make=()=>createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const a=make(),b=make();let passed=0;
function ok(value,label){if(!value)throw Error(label);passed++;console.log('PASS',label)}
function paise(value){const [whole,fraction='']=String(value).split('.');return BigInt(whole)*100n+(whole.startsWith('-')?-1n:1n)*BigInt(fraction.padEnd(2,'0'))}
for(const [client,user] of [[a,users.a],[b,users.b]]){const {data,error}=await client.auth.signInWithPassword(user);if(error||!data.user?.email_confirmed_at)throw Error('Verified normal sessions required')}
const orgA=(await a.from('organizations').select('id').like('name','Phase4 A %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
const orgB=(await b.from('organizations').select('id').like('name','Phase4 B %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
if(!orgA||!orgB)throw Error('Independent organizations unavailable');
const first=(await a.from('customer_finance_balances').select('customer_id,invoice_outstanding,unallocated_receipts,net_receivable').eq('organization_id',orgA).gt('invoice_outstanding',0).limit(1).single()).data;
ok(Boolean(first),'owner sees customer statement with live invoices');
ok(paise(first.net_receivable)===paise(first.invoice_outstanding)-paise(first.unallocated_receipts),'statement net receivable uses exact database totals');
const driver=await b.from('customer_finance_balances').select('customer_id').eq('organization_id',orgA).eq('customer_id',first.customer_id);ok(driver.data?.length===0,'driver cannot read customer statement via direct API');
const second=(await b.from('customer_finance_balances').select('customer_id,invoice_outstanding,unallocated_receipts,net_receivable').eq('organization_id',orgB).lt('net_receivable',0).limit(1).single()).data;
ok(Boolean(second)&&paise(second.unallocated_receipts)>0n,'independent organization sees its unallocated receipt as customer credit');
const foreign=await a.from('customer_finance_balances').select('customer_id').eq('organization_id',orgB).eq('customer_id',second.customer_id);ok(foreign.data?.length===0,'first organization cannot read second organization customer statement');
console.log(`PASS Phase 5 customer statements: ${passed} assertions`);
