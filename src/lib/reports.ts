import { z } from 'zod';
import { requireMembership } from '@/lib/auth';

export const reportFilters = z.object({
  kind: z.enum(['trips', 'invoices']).default('trips'),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export type ReportFilters = z.infer<typeof reportFilters>;
export const reportColumns = {
  trips: ['trip_number', 'planned_departure', 'origin', 'destination', 'status', 'booked_revenue', 'recognized_revenue', 'collected_revenue', 'direct_expenses', 'hired_vehicle_cost', 'trip_contribution'],
  invoices: ['invoice_number', 'invoice_date', 'due_date', 'display_status', 'total', 'amount_paid', 'credit_total', 'outstanding'],
} as const;

export async function loadReport(filters: ReportFilters, exportAll = false) {
  const { supabase, organizationId } = await requireMembership('finance.read');
  if (filters.from && filters.to && filters.from > filters.to) throw new Error('Invalid date range');
  const limit = exportAll ? 5000 : 50;
  const offset = exportAll ? 0 : (filters.page - 1) * limit;
  if (filters.kind === 'trips') {
    let query = supabase.from('trip_contribution').select(reportColumns.trips.join(','), { count: 'exact' }).eq('organization_id', organizationId).order('planned_departure', { ascending: false }).range(offset, offset + limit - 1);
    if (filters.from) query = query.gte('planned_departure', `${filters.from}T00:00:00+05:30`);
    if (filters.to) query = query.lte('planned_departure', `${filters.to}T23:59:59+05:30`);
    const { data, count, error } = await query;
    if (error) throw error;
    return { rows: (data ?? []) as unknown as Record<string, unknown>[], count: count ?? 0, columns: reportColumns.trips };
  }
  let query = supabase.from('invoice_balances').select(reportColumns.invoices.join(','), { count: 'exact' }).eq('organization_id', organizationId).order('invoice_date', { ascending: false }).range(offset, offset + limit - 1);
  if (filters.from) query = query.gte('invoice_date', filters.from);
  if (filters.to) query = query.lte('invoice_date', filters.to);
  const { data, count, error } = await query;
  if (error) throw error;
  return { rows: (data ?? []) as unknown as Record<string, unknown>[], count: count ?? 0, columns: reportColumns.invoices };
}
