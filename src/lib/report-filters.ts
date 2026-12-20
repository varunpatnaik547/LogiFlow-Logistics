import { z } from 'zod';

export const reportKinds = ['trips', 'fleet', 'shipments', 'revenue', 'expenses', 'receivables', 'invoices'] as const;
const emptyToUndefined=(value:unknown)=>value===''?undefined:value;
export const reportFilters = z.object({
 kind: z.enum(reportKinds).default('trips'), from: z.preprocess(emptyToUndefined,z.iso.date().optional()), to: z.preprocess(emptyToUndefined,z.iso.date().optional()),
 status: z.preprocess(emptyToUndefined,z.string().regex(/^[a-z_]{1,40}$/).optional()), customer: z.preprocess(emptyToUndefined,z.uuid().optional()), vehicle: z.preprocess(emptyToUndefined,z.uuid().optional()),
 page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type ReportFilters = z.infer<typeof reportFilters>;
export function reportRangeError(filters:ReportFilters){
 if(filters.from&&filters.to&&filters.from>filters.to)return 'Invalid date range';
 if(filters.kind==='fleet'){
  const end=filters.to??new Date().toISOString().slice(0,10);
  const start=filters.from??new Date(Date.now()-29*86400000).toISOString().slice(0,10);
  if(start>end||Date.parse(end)-Date.parse(start)>365*86400000)return 'Fleet range must be at most one year';
 }
 return null;
}
