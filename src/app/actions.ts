'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { supabaseServer } from '@/lib/supabase/server';
import { requireMembership, requireUser } from '@/lib/auth';
import { authEmailSchema, newPasswordSchema } from '@/lib/auth-validation';
const company = z.object({ name: z.string().trim().min(2).max(120), phone: z.string().trim().regex(/^[+0-9 ()-]{8,20}$/), city: z.string().trim().min(2).max(80), state: z.string().trim().min(2).max(80) });
export async function signIn(form: FormData) { const supabase = await supabaseServer(); const email = String(form.get('email') || ''); const password = String(form.get('password') || ''); const { error } = await supabase.auth.signInWithPassword({ email, password }); if (error) redirect('/login?error=invalid'); redirect('/dashboard'); }
export async function signUp(form: FormData) {
  const email = authEmailSchema.safeParse(form.get('email'));
  if (!email.success) redirect('/register?error=email');
  const password = newPasswordSchema.safeParse(form.get('password'));
  if (!password.success) redirect('/register?error=password');
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signUp({ email: email.data, password: password.data, options: { emailRedirectTo: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/auth/callback` } });
  if (error) redirect(error.code === 'over_email_send_rate_limit' ? '/register?error=rate-limit' : '/register?error=signup');
  redirect('/verify-email');
}
export async function signOut() { const supabase = await supabaseServer(); await supabase.auth.signOut(); redirect('/login'); }
export async function sendReset(form: FormData) {
  const email = authEmailSchema.safeParse(form.get('email'));
  if (!email.success) redirect('/forgot-password?error=email');
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.resetPasswordForEmail(email.data, { redirectTo: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/auth/callback?next=/reset-password` });
  if (error) redirect(error.code === 'over_email_send_rate_limit' ? '/forgot-password?error=rate-limit' : '/forgot-password?error=send');
  redirect('/forgot-password?sent=1');
}
export async function updatePassword(form: FormData) {
  const password = newPasswordSchema.safeParse(form.get('password'));
  if (!password.success) redirect('/reset-password?error=password');
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.updateUser({ password: password.data });
  if (error) redirect('/reset-password?error=1');
  redirect('/dashboard');
}
export async function createOrganization(form: FormData) { const { supabase, user } = await requireUser(); if (!user.email_confirmed_at) redirect('/verify-email'); const parsed = company.parse(Object.fromEntries(form)); const { error } = await supabase.rpc('create_organization', { p_name: parsed.name, p_phone: parsed.phone, p_city: parsed.city, p_state: parsed.state }); if (error) redirect('/onboarding?error=create'); revalidatePath('/dashboard'); redirect('/dashboard'); }
export type InviteState = { error: string | null; url: string | null };
export async function inviteMember(_previous: InviteState, form: FormData): Promise<InviteState> { const { supabase, organizationId } = await requireMembership('members.invite'); const input = z.object({ email: z.email(), role: z.enum(['operations_manager','booking_executive','accountant','driver','customer']) }).safeParse({ email: form.get('email'), role: form.get('role') }); if (!input.success) return { error: 'Enter a valid email and role.', url: null }; const { data: token, error } = await supabase.rpc('invite_member', { p_organization_id: organizationId, p_email: input.data.email, p_role: input.data.role }); if (error || !token) return { error: 'Invitation could not be created. Check for a pending invitation.', url: null }; revalidatePath('/members'); return { error: null, url: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/invite?token=${encodeURIComponent(token)}` }; }
export async function switchOrganization(form: FormData) { const { supabase } = await requireUser(); const id = z.uuid().parse(form.get('organization_id')); const { error } = await supabase.rpc('switch_organization', { p_organization_id: id }); if (error) redirect('/dashboard?error=switch'); revalidatePath('/', 'layout'); redirect('/dashboard'); }
export async function setMemberStatus(form:FormData){
 const {supabase,organizationId}=await requireMembership('members.manage');
 const userId=z.uuid().parse(form.get('user_id'));const status=z.enum(['active','suspended']).parse(form.get('status'));
 const {error}=await supabase.rpc('set_member_status',{p_org:organizationId,p_user:userId,p_status:status});
 if(error)redirect('/members?error=status');revalidatePath('/members');redirect('/members?success=status');
}
