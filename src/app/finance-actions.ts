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
