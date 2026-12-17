'use server';
import { redirect } from 'next/navigation'; import { supabaseServer } from '@/lib/supabase/server';
export async function acceptInvitation(form: FormData) { const token = String(form.get('token') || ''); const supabase = await supabaseServer(); const { error } = await supabase.rpc('accept_invitation',{ p_token: token }); if (error) redirect('/invite?error=1'); redirect('/dashboard'); }
