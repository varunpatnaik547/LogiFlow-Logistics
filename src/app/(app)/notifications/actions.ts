'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';

async function notificationContext() {
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase.from('profiles').select('active_organization_id').eq('id', user.id).single();
  const organizationId = profile?.active_organization_id;
  if (!organizationId) throw new Error('No active organization');
  const { data: membership } = await supabase.from('organization_members').select('status').eq('organization_id', organizationId).eq('user_id', user.id).single();
  if (membership?.status !== 'active') throw new Error('Inactive membership');
  return { supabase, userId: user.id, organizationId };
}

export async function setTripNotificationPreference(form: FormData) {
  const enabled = z.enum(['true', 'false']).parse(form.get('enabled')) === 'true';
  const { supabase, userId, organizationId } = await notificationContext();
  const key = { organization_id: organizationId, user_id: userId, kind: 'trip_status' };
  const { data: existing, error: readError } = await supabase.from('notification_preferences').select('enabled').match(key).maybeSingle();
  if (readError) throw new Error('Could not read notification preference');
  const result = existing
    ? await supabase.from('notification_preferences').update({ enabled, updated_at: new Date().toISOString() }).match(key)
    : await supabase.from('notification_preferences').insert({ ...key, enabled });
  if (result.error) throw new Error('Could not save notification preference');
  revalidatePath('/notifications');
}

export async function markNotificationRead(form: FormData) {
  const id = z.uuid().parse(form.get('id'));
  const { supabase, userId, organizationId } = await notificationContext();
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() })
    .eq('id', id).eq('organization_id', organizationId).eq('user_id', userId).is('read_at', null);
  if (error) throw new Error('Could not mark notification read');
  revalidatePath('/notifications');
}
