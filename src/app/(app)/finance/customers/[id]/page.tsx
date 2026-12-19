import Link from 'next/link';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {requireMembership} from '@/lib/auth';
import {PrintButton} from '@/components/print-button';

export default async function CustomerStatement({params}:{params:Promise<{id:string}>}){
 const {supabase,organizationId}=await requireMembership('finance.read');
 const customerId=z.uuid().safeParse((await params).id);if(!customerId.success)notFound();
 const [{data:summary},{data:invoices},{data:payments},{data:credits}]=await Promise.all([
  supabase.from('customer_finance_balances').select('company_name,invoice_outstanding,unallocated_receipts,net_receivable').eq('organization_id',organizationId).eq('customer_id',customerId.data).single(),
  supabase.from('invoice_balances').select('id,invoice_number,invoice_date,due_date,total,amount_paid,credit_total,outstanding,display_status').eq('organization_id',organizationId).eq('customer_id',customerId.data).order('invoice_date',{ascending:false}).limit(500),
  supabase.from('customer_payment_balances').select('id,payment_date,reference,amount,allocated,unallocated,status,reversal_reason').eq('organization_id',organizationId).eq('customer_id',customerId.data).order('payment_date',{ascending:false}).limit(500),
  supabase.from('invoice_credit_notes').select('id,invoice_id,credit_number,credit_date,amount,reason,status,reversal_reason').eq('organization_id',organizationId).eq('customer_id',customerId.data).order('credit_date',{ascending:false}).limit(500),
 ]);
 if(!summary)notFound();
 return <><div className="flex justify-between items-center gap-3 print:hidden"><Link className="text-teal-700" href="/finance/invoices">← Invoices</Link><PrintButton/></div><h1 className="text-3xl font-bold mt-4">Customer statement · {summary.company_name}</h1><p className="text-sm text-slate-600 mt-2">Issued invoice balances, unallocated receipts, and credit notes are shown separately. Net receivable subtracts unallocated receipts from invoice outstanding; a negative amount is a customer credit.</p><section className="card p-5 mt-6 grid sm:grid-cols-3 gap-4"><p className="text-sm">Invoice outstanding<br/><strong>INR {summary.invoice_outstanding}</strong></p><p className="text-sm">Unallocated receipts<br/><strong>INR {summary.unallocated_receipts}</strong></p><p className="text-sm">Net receivable<br/><strong>INR {summary.net_receivable}</strong></p></section>
 <section className="card p-5 mt-6"><h2 className="font-semibold">Invoices</h2>{invoices?.map(i=><div key={i.id} className="border-t py-3 mt-2 text-sm flex flex-wrap justify-between gap-3"><div><Link className="text-teal-700 font-semibold print:text-black" href={`/finance/invoices/${i.id}`}>{i.invoice_number}</Link> · {i.display_status.replaceAll('_',' ')}<p>{i.invoice_date} · due {i.due_date}</p></div><div className="text-right">Total INR {i.total}<br/>Paid INR {i.amount_paid} · Credits INR {i.credit_total}<br/><strong>Outstanding INR {i.outstanding}</strong></div></div>)}{!invoices?.length&&<p className="text-sm text-slate-500 mt-3">No invoices.</p>}</section>
 <section className="card p-5 mt-6"><h2 className="font-semibold">Receipts</h2>{payments?.map(p=><div key={p.id} className="border-t py-3 mt-2 text-sm"><strong>{p.reference}</strong> · {p.payment_date} · {p.status}<p>Received INR {p.amount} · Allocated INR {p.allocated} · Unallocated INR {p.unallocated}</p>{p.reversal_reason&&<p className="text-red-700">Reversed: {p.reversal_reason}</p>}</div>)}{!payments?.length&&<p className="text-sm text-slate-500 mt-3">No receipts.</p>}</section>
 <section className="card p-5 mt-6"><h2 className="font-semibold">Credit notes</h2>{credits?.map(c=><div key={c.id} className="border-t py-3 mt-2 text-sm"><strong>{c.credit_number}</strong> · {c.credit_date} · INR {c.amount} · {c.status}<p>{c.reason}</p>{c.reversal_reason&&<p className="text-red-700">Reversed: {c.reversal_reason}</p>}</div>)}{!credits?.length&&<p className="text-sm text-slate-500 mt-3">No credit notes.</p>}</section><p className="text-xs text-slate-500 mt-5">Showing up to 500 records per section. Review tax and statement wording with an accountant before external use.</p></>;
}
