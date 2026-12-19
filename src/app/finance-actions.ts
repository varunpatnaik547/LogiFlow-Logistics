'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';

const id=z.uuid();
const amount=z.string().regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/);
export async function reviewExpense(form:FormData){
 const {supabase,organizationId,role}=await requireMembership('finance.read');
 if(!['owner','operations_manager','accountant'].includes(role))redirect('/dashboard');
 const tripId=id.parse(form.get('trip_id')),expenseId=id.parse(form.get('expense_id'));
 const next=z.enum(['under_review','approved','rejected']).parse(form.get('next'));
 const reason=z.string().trim().max(500).parse(form.get('reason')??'');
 if(next==='rejected'&&reason.length<5)redirect(`/trips/${tripId}/driver-operations?error=review`);
 const {error}=await supabase.rpc('review_trip_expense',{p_org:organizationId,p_expense:expenseId,p_next:next,p_reason:reason||null});
 if(error)redirect(`/trips/${tripId}/driver-operations?error=review`);
 revalidatePath(`/trips/${tripId}/driver-operations`);redirect(`/trips/${tripId}/driver-operations`);
}
export async function recordAdvance(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const parsed=z.object({trip_id:id,amount,payment_date:z.iso.date(),payment_method:z.enum(['cash','upi','bank_transfer','cheque']),reference:z.string().trim().min(3).max(100),notes:z.string().trim().max(1000)}).safeParse(Object.fromEntries(form));
 if(!parsed.success)redirect('/finance/advances?error=validation');
 const {trip_id,...data}=parsed.data;
 const {error}=await supabase.rpc('record_driver_advance',{p_org:organizationId,p_trip:trip_id,p_amount:data.amount,p_date:data.payment_date,p_method:data.payment_method,p_reference:data.reference,p_notes:data.notes||null});
 if(error)redirect('/finance/advances?error=record');
 revalidatePath('/finance/advances');redirect('/finance/advances');
}
export async function reverseAdvance(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const advanceId=id.parse(form.get('advance_id')),reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('reverse_driver_advance',{p_org:organizationId,p_advance:advanceId,p_reason:reason});
 if(error)redirect('/finance/advances?error=reverse');
 revalidatePath('/finance/advances');redirect('/finance/advances');
}
export async function openDriverSettlement(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const tripId=id.parse(form.get('trip_id'));
 const {error}=await supabase.rpc('open_driver_settlement',{p_org:organizationId,p_trip:tripId});
 if(error)redirect('/finance/settlements?error=open');
 revalidatePath('/finance/settlements');redirect('/finance/settlements');
}
export async function recordDriverSettlementTransfer(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const parsed=z.object({settlement_id:id,direction:z.enum(['reimbursement','repayment']),amount,payment_date:z.iso.date(),payment_method:z.enum(['cash','upi','bank_transfer','cheque']),reference:z.string().trim().min(3).max(100)}).safeParse(Object.fromEntries(form));
 if(!parsed.success)redirect('/finance/settlements?error=validation');
 const d=parsed.data;
 const {error}=await supabase.rpc('record_driver_settlement_transfer',{p_org:organizationId,p_settlement:d.settlement_id,p_direction:d.direction,p_amount:d.amount,p_date:d.payment_date,p_method:d.payment_method,p_reference:d.reference});
 if(error)redirect('/finance/settlements?error=transfer');
 revalidatePath('/finance/settlements');redirect('/finance/settlements');
}
export async function reverseDriverSettlementTransfer(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const transferId=id.parse(form.get('transfer_id')),reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('reverse_driver_settlement_transfer',{p_org:organizationId,p_transfer:transferId,p_reason:reason});
 if(error)redirect('/finance/settlements?error=reverse');
 revalidatePath('/finance/settlements');redirect('/finance/settlements');
}
export async function approveDriverSettlement(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const settlementId=id.parse(form.get('settlement_id'));
 const {error}=await supabase.rpc('approve_driver_settlement',{p_org:organizationId,p_settlement:settlementId});
 if(error)redirect('/finance/settlements?error=approve');
 revalidatePath('/finance/settlements');redirect('/finance/settlements');
}
export async function recordVendorHireCost(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const parsed=z.object({trip_id:id,amount,notes:z.string().trim().max(1000)}).safeParse(Object.fromEntries(form));
 if(!parsed.success)redirect('/finance/vendors?error=validation');
 const {error}=await supabase.rpc('record_vendor_hire_cost',{p_org:organizationId,p_trip:parsed.data.trip_id,p_amount:parsed.data.amount,p_notes:parsed.data.notes||null});
 if(error)redirect('/finance/vendors?error=cost');revalidatePath('/finance/vendors');redirect('/finance/vendors');
}
export async function voidVendorHireCost(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const costId=id.parse(form.get('cost_id')),reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('void_vendor_hire_cost',{p_org:organizationId,p_cost:costId,p_reason:reason});
 if(error)redirect('/finance/vendors?error=void');revalidatePath('/finance/vendors');redirect('/finance/vendors');
}
export async function openVendorSettlement(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const costId=id.parse(form.get('cost_id'));
 const {error}=await supabase.rpc('open_vendor_settlement',{p_org:organizationId,p_cost:costId});
 if(error)redirect('/finance/vendors?error=open');revalidatePath('/finance/vendors');redirect('/finance/vendors');
}
export async function recordVendorPayment(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');
 const parsed=z.object({settlement_id:id,amount,payment_date:z.iso.date(),payment_method:z.enum(['cash','upi','bank_transfer','cheque']),reference:z.string().trim().min(3).max(100)}).safeParse(Object.fromEntries(form));
 if(!parsed.success)redirect('/finance/vendors?error=validation');const d=parsed.data;
 const {error}=await supabase.rpc('record_vendor_settlement_payment',{p_org:organizationId,p_settlement:d.settlement_id,p_amount:d.amount,p_date:d.payment_date,p_method:d.payment_method,p_reference:d.reference});
 if(error)redirect('/finance/vendors?error=payment');revalidatePath('/finance/vendors');redirect('/finance/vendors');
}
export async function reverseVendorPayment(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const paymentId=id.parse(form.get('payment_id')),reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('reverse_vendor_settlement_payment',{p_org:organizationId,p_payment:paymentId,p_reason:reason});
 if(error)redirect('/finance/vendors?error=reverse');revalidatePath('/finance/vendors');redirect('/finance/vendors');
}
export async function approveVendorSettlement(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const settlementId=id.parse(form.get('settlement_id'));
 const {error}=await supabase.rpc('approve_vendor_settlement',{p_org:organizationId,p_settlement:settlementId});
 if(error)redirect('/finance/vendors?error=approve');revalidatePath('/finance/vendors');redirect('/finance/vendors');
}
export async function amendVendorHireCost(form:FormData){
 const {supabase,organizationId}=await requireMembership('finance.write');const d=z.object({cost_id:id,amount,reason:z.string().trim().min(5).max(500)}).safeParse(Object.fromEntries(form));
 if(!d.success)redirect('/finance/vendors?error=validation');
 const {error}=await supabase.rpc('amend_vendor_hire_cost',{p_org:organizationId,p_cost:d.data.cost_id,p_amount:d.data.amount,p_reason:d.data.reason});
 if(error)redirect('/finance/vendors?error=amend');revalidatePath('/finance/vendors');redirect('/finance/vendors');
}
