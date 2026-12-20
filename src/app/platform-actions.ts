'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function managePlatformSubscription(form: FormData) {
  const { supabase } = await requireUser();
  const organizationId = String(form.get('organization_id') ?? '');
  const plan = String(form.get('plan') ?? '');
  const status = String(form.get('status') ?? '');
  const periodEnd = String(form.get('period_end') ?? '');
  const graceEnd = String(form.get('grace_end') ?? '');
  const reason = String(form.get('reason') ?? '').trim();
  if (!uuid.test(organizationId) || !['trial', 'starter', 'growth', 'pro'].includes(plan) || !['trialing', 'past_due', 'canceled', 'expired'].includes(status) || !Number.isFinite(Date.parse(periodEnd)) || (graceEnd && !Number.isFinite(Date.parse(graceEnd))) || reason.length < 10 || reason.length > 500) redirect('/platform?error=invalid');
  const { error } = await supabase.rpc('platform_manage_subscription', { p_org: organizationId, p_plan: plan, p_status: status, p_period_end: new Date(periodEnd).toISOString(), p_grace_end: graceEnd ? new Date(graceEnd).toISOString() : null, p_reason: reason });
  if (error) redirect('/platform?error=denied');
  revalidatePath('/platform');
  redirect('/platform?updated=1');
}

export async function setPlatformOrganizationStatus(form: FormData) {
  const { supabase } = await requireUser();
  const organizationId = String(form.get('organization_id') ?? '');
  const status = String(form.get('status') ?? '');
  const reason = String(form.get('reason') ?? '').trim();
  if (!uuid.test(organizationId) || !['active', 'trial', 'suspended'].includes(status) || reason.length < 10 || reason.length > 500) redirect('/platform?error=invalid');
  const { error } = await supabase.rpc('platform_set_organization_status', { p_org: organizationId, p_status: status, p_reason: reason });
  if (error) redirect('/platform?error=denied');
  revalidatePath('/platform');
  redirect('/platform?updated=1');
}

export async function updatePlatformPlan(form: FormData) {
  const { supabase } = await requireUser();
  const code = String(form.get('code') ?? '');
  const price = Number(form.get('price_paise'));
  const members = Number(form.get('members'));
  const vehicles = Number(form.get('vehicles'));
  const bookings = Number(form.get('bookings'));
  const reason = String(form.get('reason') ?? '').trim();
  if (!['starter', 'growth', 'pro'].includes(code) || ![price, members, vehicles, bookings].every(Number.isSafeInteger) || reason.length < 10 || reason.length > 500) redirect('/platform?error=invalid');
  const { error } = await supabase.rpc('platform_update_plan', { p_code: code, p_price_paise: price, p_members: members, p_vehicles: vehicles, p_bookings: bookings, p_reason: reason });
  if (error) redirect('/platform?error=denied');
  revalidatePath('/platform');
  revalidatePath('/billing');
  redirect('/platform?updated=1');
}
