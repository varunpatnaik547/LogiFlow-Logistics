import fs from 'node:fs';
import crypto from 'node:crypto';
import {createClient} from '@supabase/supabase-js';

const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split('\n').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
const users=JSON.parse(fs.readFileSync(process.env.LOGIFLOW_TEST_USERS_FILE||'/home/varun/logiflow-phase4-test-users.json','utf8'));
const make=()=>createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const a=make(),b=make();let passed=0;const marker=crypto.randomBytes(4).toString('hex'),today=new Date().toISOString().slice(0,10);
function ok(v,label){if(!v)throw Error(label);passed++;console.log('PASS',label)}
async function rpc(client,name,args){const {data,error}=await client.rpc(name,args);if(error)throw Error(`${name}: ${error.code} ${error.message}`);return data}
function paise(value){const [whole,fraction='']=String(value).split('.');return BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'))}
function money(value){const sign=value<0n?'-':'';const n=value<0n?-value:value;return `${sign}${n/100n}.${String(n%100n).padStart(2,'0')}`}
for(const [client,user] of [[a,users.a],[b,users.b]]){const {data,error}=await client.auth.signInWithPassword(user);if(error||!data.user?.email_confirmed_at)throw Error('Verified normal sessions required')}
const orgA=(await a.from('organizations').select('id').like('name','Phase4 A %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
const orgB=(await b.from('organizations').select('id').like('name','Phase4 B %').order('created_at',{ascending:false}).limit(1).single()).data?.id;
if(!orgA||!orgB)throw Error('Independent test organizations unavailable');
const vendorTrip=(await a.from('vendor_hire_costs').select('trip_id').eq('organization_id',orgA).eq('status','agreed').order('created_at',{ascending:false}).limit(1).single()).data?.trip_id;
const driverTrip=(await a.from('driver_settlements').select('trip_id').eq('organization_id',orgA).order('created_at',{ascending:false}).limit(1).single()).data?.trip_id;
if(!vendorTrip||!driverTrip||vendorTrip===driverTrip)throw Error('Two independent delivered trips required');
async function lrForTrip(trip){const allocation=(await a.from('trip_bookings').select('id,booking_id').eq('organization_id',orgA).eq('trip_id',trip).eq('status','active').limit(1).single()).data;if(!allocation)throw Error('Cargo allocation required');const booking=(await a.from('bookings').select('customer_id').eq('id',allocation.booking_id).single()).data;const lr=await rpc(a,'create_lorry_receipt',{p_org:orgA,p_trip_booking:allocation.id});return{lr,customer:booking.customer_id}}
const first=await lrForTrip(vendorTrip),second=await lrForTrip(driverTrip);ok(first.customer===second.customer,'two delivered LRs belong to the same tenant customer');
const foreignRule=await b.rpc('create_invoice_tax_rule',{p_org:orgA,p_name:'Foreign',p_treatment:'exempt',p_rate:'0'});ok(Boolean(foreignRule.error),'driver/foreign owner cannot configure tax in another tenant');
const badRate=await a.rpc('create_invoice_tax_rule',{p_org:orgA,p_name:'Bad rate',p_treatment:'forward_charge',p_rate:'5.555'});ok(Boolean(badRate.error),'tax fraction beyond two decimals rejected');
const forward=await rpc(a,'create_invoice_tax_rule',{p_org:orgA,p_name:`Forward configured ${marker}`,p_treatment:'forward_charge',p_rate:'5.50'});
const reverse=await rpc(a,'create_invoice_tax_rule',{p_org:orgA,p_name:`Reverse configured ${marker}`,p_treatment:'reverse_charge',p_rate:'0'});
const invalidReverse=await a.rpc('create_invoice_tax_rule',{p_org:orgA,p_name:'Invalid reverse',p_treatment:'reverse_charge',p_rate:'5.00'});ok(Boolean(invalidReverse.error),'reverse charge cannot add output tax');
const directRule=await b.from('invoice_tax_rules').insert({organization_id:orgA,name:'Spoof',treatment:'exempt',rate_percent:'0',created_by:(await b.auth.getUser()).data.user.id});ok(Boolean(directRule.error),'direct tax-rule insert denied');
const draft=await rpc(a,'create_freight_invoice',{p_org:orgA,p_customer:first.customer,p_lr_ids:[first.lr,second.lr],p_tax_rule:forward,p_charges:'10.10',p_discount:'0.05',p_date:today,p_due:today,p_notes:'Multi LR test'});
const draftRow=(await a.from('freight_invoices').select('invoice_number,subtotal,additional_charges,discount,tax_amount,total,status').eq('id',draft).single()).data;
const base=paise(draftRow.subtotal)+1010n-5n,tax=(base*550n+5000n)/10000n;
ok(draftRow.status==='draft'&&paise(draftRow.tax_amount)===tax&&paise(draftRow.total)===base+tax,'multi-line invoice uses precise configured tax and discount');
const lines=await a.from('freight_invoice_lines').select('id').eq('invoice_id',draft);ok(lines.data?.length===2,'both delivered LR lines are snapshotted');
const duplicate=await a.rpc('create_freight_invoice',{p_org:orgA,p_customer:first.customer,p_lr_ids:[first.lr],p_tax_rule:forward,p_charges:'0',p_discount:'0',p_date:today,p_due:today});ok(Boolean(duplicate.error),'active LR cannot be billed twice');
const foreignRead=await b.from('freight_invoices').select('id').eq('id',draft);ok(foreignRead.data?.length===0,'driver cannot read tenant invoice through direct API');
const wrongTenant=await b.rpc('create_freight_invoice',{p_org:orgB,p_customer:first.customer,p_lr_ids:[first.lr],p_tax_rule:forward,p_charges:'0',p_discount:'0',p_date:today,p_due:today});ok(Boolean(wrongTenant.error),'foreign organization cannot bill another tenant LR');
const directEdit=await a.from('freight_invoices').update({total:'1.00'},{count:'exact'}).eq('id',draft);ok(Boolean(directEdit.error)||directEdit.count===0,'direct invoice mutation denied even to owner');
await rpc(a,'cancel_freight_invoice',{p_org:orgA,p_invoice:draft,p_reason:'Split into two customer invoices'});const voided=await a.from('freight_invoice_lines').select('status').eq('invoice_id',draft);ok(voided.data?.every(x=>x.status==='voided'),'cancelled draft releases LR lines with retained history');
const args=(lr,taxRule,replaces=null)=>({p_org:orgA,p_customer:first.customer,p_lr_ids:[lr],p_tax_rule:taxRule,p_charges:'0',p_discount:'0',p_date:today,p_due:today,p_replaces:replaces});
const [one,two]=await Promise.all([rpc(a,'create_freight_invoice',args(first.lr,forward,draft)),rpc(a,'create_freight_invoice',args(second.lr,reverse))]);
const invoices=(await a.from('freight_invoices').select('id,invoice_number,total,tax_amount,tax_treatment').in('id',[one,two])).data;
ok(invoices?.length===2&&invoices[0].invoice_number!==invoices[1].invoice_number,'concurrent invoice numbers are unique');
const oneRow=invoices.find(x=>x.id===one),twoRow=invoices.find(x=>x.id===two);ok(twoRow.tax_amount===0&&twoRow.tax_treatment==='reverse_charge','reverse-charge invoice has no output tax');
await rpc(a,'issue_freight_invoice',{p_org:orgA,p_invoice:one});await rpc(a,'issue_freight_invoice',{p_org:orgA,p_invoice:two});
const reissue=await a.rpc('issue_freight_invoice',{p_org:orgA,p_invoice:one});ok(Boolean(reissue.error),'issued invoice cannot be issued again');
const initial=await a.from('invoice_balances').select('id,outstanding,display_status').in('id',[one,two]);ok(initial.data?.length===2&&initial.data.every(x=>x.outstanding>0),'issued invoices expose outstanding balances');
const reference=`PAY-${marker}`;
const badPay=await a.rpc('record_customer_payment',{p_org:orgA,p_customer:first.customer,p_amount:'1.001',p_date:today,p_method:'upi',p_reference:'BAD-'+marker});ok(Boolean(badPay.error),'fractional paise payment rejected');
const payment=await rpc(a,'record_customer_payment',{p_org:orgA,p_customer:first.customer,p_amount:'80.01',p_date:today,p_method:'upi',p_reference:reference});
const payDuplicate=await a.rpc('record_customer_payment',{p_org:orgA,p_customer:first.customer,p_amount:'80.01',p_date:today,p_method:'upi',p_reference:reference});ok(Boolean(payDuplicate.error),'duplicate payment reference rejected');
await rpc(a,'allocate_customer_payment',{p_org:orgA,p_payment:payment,p_invoice:one,p_amount:'50.01'});
await rpc(a,'allocate_customer_payment',{p_org:orgA,p_payment:payment,p_invoice:two,p_amount:'25.00'});
const allocs=await a.from('payment_allocations').select('id,amount').eq('payment_id',payment).eq('status','active');ok(allocs.data?.length===2,'one payment allocates across two invoices');
const overPayment=await a.rpc('allocate_customer_payment',{p_org:orgA,p_payment:payment,p_invoice:one,p_amount:'5.01'});ok(Boolean(overPayment.error),'allocation above unallocated payment rejected');
const balanceOne=(await a.from('invoice_balances').select('amount_paid,outstanding,display_status').eq('id',one).single()).data;ok(balanceOne.amount_paid===50.01&&balanceOne.display_status==='partially_paid','partial invoice payment and outstanding shown');
const foreignAllocation=await b.rpc('allocate_customer_payment',{p_org:orgB,p_payment:payment,p_invoice:one,p_amount:'1.00'});ok(Boolean(foreignAllocation.error),'foreign organization cannot allocate tenant payment');
await rpc(a,'reverse_customer_payment',{p_org:orgA,p_payment:payment,p_reason:'Bank transaction failed'});const reversed=await a.from('payment_allocations').select('status').eq('payment_id',payment);ok(reversed.data?.every(x=>x.status==='reversed'),'payment reversal retains reversed allocations');
const restored=(await a.from('invoice_balances').select('amount_paid,outstanding').eq('id',one).single()).data;ok(restored.amount_paid===0&&paise(restored.outstanding)===paise(oneRow.total),'reversal restores exact invoice balance');
const credit=await rpc(a,'issue_invoice_credit_note',{p_org:orgA,p_invoice:one,p_amount:'5.01',p_date:today,p_reason:'Freight price adjustment'});const credited=(await a.from('invoice_balances').select('credit_total,outstanding').eq('id',one).single()).data;ok(credited.credit_total===5.01&&paise(credited.outstanding)===paise(oneRow.total)-501n,'credit note reduces outstanding without editing invoice');
const overCredit=await a.rpc('issue_invoice_credit_note',{p_org:orgA,p_invoice:one,p_amount:String(oneRow.total),p_date:today,p_reason:'Too large credit'});ok(Boolean(overCredit.error),'credit above outstanding rejected');
await rpc(a,'reverse_invoice_credit_note',{p_org:orgA,p_credit:credit,p_reason:'Incorrect adjustment'});const restoredCredit=(await a.from('invoice_balances').select('credit_total').eq('id',one).single()).data;ok(restoredCredit.credit_total===0,'credit reversal restores outstanding');
const totalPayment=money(paise(oneRow.total)+paise(twoRow.total));const finalPayment=await rpc(a,'record_customer_payment',{p_org:orgA,p_customer:first.customer,p_amount:totalPayment,p_date:today,p_method:'bank_transfer',p_reference:`FINAL-${marker}`});
await rpc(a,'allocate_customer_payment',{p_org:orgA,p_payment:finalPayment,p_invoice:one,p_amount:String(oneRow.total)});await rpc(a,'allocate_customer_payment',{p_org:orgA,p_payment:finalPayment,p_invoice:two,p_amount:String(twoRow.total)});
const paid=await a.from('invoice_balances').select('id,outstanding,display_status').in('id',[one,two]);ok(paid.data?.every(x=>x.outstanding===0&&x.display_status==='paid'),'both invoices reach paid status exactly');
const cancelPaid=await a.rpc('cancel_freight_invoice',{p_org:orgA,p_invoice:one,p_reason:'Cannot cancel paid invoice'});ok(Boolean(cancelPaid.error),'paid issued invoice cannot be cancelled without reversing allocations');
const directPaymentDelete=await b.from('customer_payments').delete({count:'exact'}).eq('id',finalPayment);ok(Boolean(directPaymentDelete.error)||directPaymentDelete.count===0,'driver cannot delete customer payment directly');
console.log(`PASS Phase 5 invoice and payment integration: ${passed} assertions`);
