'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';

export async function linkCustomerAccount(form: FormData) {
  const { supabase, organizationId, role } = await requireMembership('members.manage');
  if (role !== 'owner') redirect('/forbidden');
  const parsed = z.object({ customer_id: z.uuid(), user_id: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect('/customer-links?error=invalid');
  const { error } = await supabase.rpc('link_customer_account', { p_org: organizationId, p_customer: parsed.data.customer_id, p_user: parsed.data.user_id });
  if (error) redirect('/customer-links?error=link');
  revalidatePath('/customer-links');
  redirect('/customer-links?success=1');
}
