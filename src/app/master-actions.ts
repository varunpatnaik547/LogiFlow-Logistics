'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';
import { parseMasterInput, parseMasterKind, type MasterKind } from '@/lib/master-data';

export type MasterState = { error: string | null; success: string | null };
const tableFor = (kind: MasterKind) => kind;
export async function saveMaster(_previous: MasterState, form: FormData): Promise<MasterState> {
  const kind = parseMasterKind(String(form.get('kind')));
  const permission = kind === 'branches' ? 'branches.manage' : 'masters.write';
  const { supabase, organizationId, user } = await requireMembership(permission);
  const id = String(form.get('id') || '');
  if (id && !z.uuid().safeParse(id).success) return { error: 'Invalid record ID.', success: null };
  let values: Record<string,string|number|null>;
  try { values = parseMasterInput(kind, form); } catch (error) { return { error: error instanceof Error ? error.message : 'Invalid input.', success: null }; }
  const table = tableFor(kind);
  const request = id
    ? supabase.from(table).update(values).eq('organization_id',organizationId).eq('id',id).select('id').single()
    : supabase.from(table).insert({ ...values, organization_id: organizationId, created_by: user.id }).select('id').single();
  const { error } = await request;
  if (error) return { error: error.code === '23505' ? 'A record with this name or identifier already exists.' : 'Could not save the record.', success: null };
  revalidatePath(`/masters/${kind}`);
  return { error: null, success: 'Saved.' };
}
export async function deleteMaster(form: FormData) {
  const kind = parseMasterKind(String(form.get('kind')));
  const id = z.uuid().parse(form.get('id'));
  const { supabase, organizationId } = await requireMembership(kind === 'branches' ? 'branches.manage' : 'masters.write');
  const { error } = await supabase.from(tableFor(kind)).delete().eq('organization_id',organizationId).eq('id',id);
  if (error) throw new Error('Could not delete this record; it may be in use.');
  revalidatePath(`/masters/${kind}`);
}
