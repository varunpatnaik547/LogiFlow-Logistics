'use server';
import {revalidatePath} from 'next/cache';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {requireMembership} from '@/lib/auth';

const id=z.uuid(),money=z.string().regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/);
export async function createTaxRule(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const d=z.object({name:z.string().trim().min(2).max(100),treatment:z.enum(['forward_charge','reverse_charge','exempt']),rate_percent:money}).safeParse(Object.fromEntries(form));
 if(!d.success)redirect('/finance/invoices?error=validation');
 const {error}=await supabase.rpc('create_invoice_tax_rule',{p_org:organizationId,p_name:d.data.name,p_treatment:d.data.treatment,p_rate:d.data.rate_percent});
 if(error)redirect('/finance/invoices?error=tax');revalidatePath('/finance/invoices');redirect('/finance/invoices');
}
export async function deactivateTaxRule(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const rule=id.parse(form.get('rule_id'));
 const {error}=await supabase.rpc('deactivate_invoice_tax_rule',{p_org:organizationId,p_rule:rule});
 if(error)redirect('/finance/invoices?error=tax');revalidatePath('/finance/invoices');redirect('/finance/invoices');
}
export async function createInvoice(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const d=z.object({customer_id:id,tax_rule_id:id,charges:money,discount:money,invoice_date:z.iso.date(),due_date:z.iso.date(),notes:z.string().trim().max(1000),replaces_invoice_id:z.union([z.literal(''),id])}).safeParse(Object.fromEntries(form));
 const lrs=z.array(id).min(1).max(100).safeParse(form.getAll('lr_id'));
 if(!d.success||!lrs.success)redirect('/finance/invoices?error=validation');
 const {data,error}=await supabase.rpc('create_freight_invoice',{p_org:organizationId,p_customer:d.data.customer_id,p_lr_ids:lrs.data,p_tax_rule:d.data.tax_rule_id,p_charges:d.data.charges,p_discount:d.data.discount,p_date:d.data.invoice_date,p_due:d.data.due_date,p_notes:d.data.notes||null,p_replaces:d.data.replaces_invoice_id||null});
 if(error||!data)redirect('/finance/invoices?error=create');revalidatePath('/finance/invoices');redirect(`/finance/invoices/${data}`);
}
export async function issueInvoice(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const invoice=id.parse(form.get('invoice_id'));
 const {error}=await supabase.rpc('issue_freight_invoice',{p_org:organizationId,p_invoice:invoice});
 if(error)redirect(`/finance/invoices/${invoice}?error=issue`);revalidatePath(`/finance/invoices/${invoice}`);redirect(`/finance/invoices/${invoice}`);
}
export async function cancelInvoice(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const invoice=id.parse(form.get('invoice_id')),reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('cancel_freight_invoice',{p_org:organizationId,p_invoice:invoice,p_reason:reason});
 if(error)redirect(`/finance/invoices/${invoice}?error=cancel`);revalidatePath(`/finance/invoices/${invoice}`);redirect(`/finance/invoices/${invoice}`);
}
export async function recordCustomerPayment(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const d=z.object({customer_id:id,amount:money,payment_date:z.iso.date(),payment_method:z.enum(['cash','upi','bank_transfer','cheque']),reference:z.string().trim().min(3).max(100),transaction_reference:z.string().trim().max(160),notes:z.string().trim().max(1000)}).safeParse(Object.fromEntries(form));
 if(!d.success)redirect('/finance/payments?error=validation');
 const {error}=await supabase.rpc('record_customer_payment',{p_org:organizationId,p_customer:d.data.customer_id,p_amount:d.data.amount,p_date:d.data.payment_date,p_method:d.data.payment_method,p_reference:d.data.reference,p_transaction_reference:d.data.transaction_reference||null,p_notes:d.data.notes||null});
 if(error)redirect('/finance/payments?error=record');revalidatePath('/finance/payments');redirect('/finance/payments');
}
export async function allocateCustomerPayment(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const d=z.object({payment_id:id,invoice_id:id,amount:money}).safeParse(Object.fromEntries(form));
 if(!d.success)redirect('/finance/payments?error=validation');
 const {error}=await supabase.rpc('allocate_customer_payment',{p_org:organizationId,p_payment:d.data.payment_id,p_invoice:d.data.invoice_id,p_amount:d.data.amount});
 if(error)redirect('/finance/payments?error=allocate');revalidatePath('/finance/payments');revalidatePath(`/finance/invoices/${d.data.invoice_id}`);redirect('/finance/payments');
}
export async function reverseCustomerPayment(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const payment=id.parse(form.get('payment_id')),reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('reverse_customer_payment',{p_org:organizationId,p_payment:payment,p_reason:reason});
 if(error)redirect('/finance/payments?error=reverse');revalidatePath('/finance/payments');revalidatePath('/finance/invoices');redirect('/finance/payments');
}
export async function issueCreditNote(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const d=z.object({invoice_id:id,amount:money,credit_date:z.iso.date(),reason:z.string().trim().min(5).max(500)}).safeParse(Object.fromEntries(form));
 if(!d.success)redirect('/finance/invoices?error=validation');
 const {error}=await supabase.rpc('issue_invoice_credit_note',{p_org:organizationId,p_invoice:d.data.invoice_id,p_amount:d.data.amount,p_date:d.data.credit_date,p_reason:d.data.reason});
 if(error)redirect(`/finance/invoices/${d.data.invoice_id}?error=credit`);revalidatePath(`/finance/invoices/${d.data.invoice_id}`);redirect(`/finance/invoices/${d.data.invoice_id}`);
}
export async function reverseCreditNote(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const credit=id.parse(form.get('credit_id')),invoice=id.parse(form.get('invoice_id')),reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('reverse_invoice_credit_note',{p_org:organizationId,p_credit:credit,p_reason:reason});
 if(error)redirect(`/finance/invoices/${invoice}?error=credit`);revalidatePath(`/finance/invoices/${invoice}`);redirect(`/finance/invoices/${invoice}`);
}
