import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import { can, type Permission, type Role } from '@/lib/permissions';
export async function requireUser() { const supabase = await supabaseServer(); const { data: { user } } = await supabase.auth.getUser(); if (!user) redirect('/login'); return { supabase, user }; }
export async function requireMembership(permission: Permission) {
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase.from('profiles').select('active_organization_id').eq('id', user.id).single();
  if (!profile?.active_organization_id) redirect('/onboarding');
  const { data: membership } = await supabase.from('organization_members').select('role,status,organization_id').eq('organization_id', profile.active_organization_id).eq('user_id', user.id).single();
  if (!membership || membership.status !== 'active' || !can(membership.role as Role, permission)) redirect('/onboarding');
  return { supabase, user, organizationId: membership.organization_id as string, role: membership.role as Role };
}
