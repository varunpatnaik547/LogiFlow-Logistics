import { requireMembership } from '@/lib/auth';

import { reportRangeError, type ReportFilters } from '@/lib/report-filters';
export { reportKinds, reportFilters, reportRangeError } from '@/lib/report-filters';
export const reportColumns = {
 trips: ['trip_number','planned_departure','origin','destination','status','recognized_revenue','direct_expenses','hired_vehicle_cost','trip_contribution'],
 fleet: ['registration_number','trip_count','scheduled_hours','utilization_percent'],
 shipments: ['booking_number','booking_date','status','customer_id','expected_delivery','quantity','weight_kg','estimated_freight'],
 revenue: ['invoice_number','invoice_date','customer_id','total','amount_paid','credit_total','outstanding'],
 expenses: ['trip_number','planned_departure','status','direct_expenses','hired_vehicle_cost'],
 receivables: ['invoice_number','invoice_date','due_date','customer_id','total','outstanding','display_status'],
 invoices: ['invoice_number','invoice_date','due_date','display_status','total','amount_paid','credit_total','outstanding'],
} as const;

export async function loadReport(filters: ReportFilters, exportAll = false) {
 const { supabase, organizationId } = await requireMembership('finance.read');
 const rangeError=reportRangeError(filters);if(rangeError)throw new Error(rangeError);
 const limit = exportAll ? 5000 : 50, offset = exportAll ? 0 : (filters.page - 1) * limit;
 const columns = reportColumns[filters.kind];
 if (filters.kind === 'fleet') {
  const end = filters.to ?? new Date().toISOString().slice(0,10);
  const start = filters.from ?? new Date(Date.now()-29*86400000).toISOString().slice(0,10);
  const [{data,error},{count,error:countError}] = await Promise.all([
   supabase.rpc('report_fleet_utilization',{p_org:organizationId,p_from:start,p_to:end,p_limit:limit,p_offset:offset}),
   supabase.from('vehicles').select('*',{count:'exact',head:true}).eq('organization_id',organizationId),
  ]);
  if(error||countError)throw error??countError;
  return {rows:(data??[]) as Record<string,unknown>[],count:count??0,columns};
 }
 if(filters.kind==='shipments'){
  let query=supabase.from('bookings').select(columns.join(','),{count:'exact'}).eq('organization_id',organizationId).order('booking_date',{ascending:false}).range(offset,offset+limit-1);
  if(filters.from)query=query.gte('booking_date',filters.from);
  if(filters.to)query=query.lte('booking_date',filters.to);
  if(filters.status)query=query.eq('status',filters.status);
  if(filters.customer)query=query.eq('customer_id',filters.customer);
  const {data,count,error}=await query;if(error)throw error;
  return {rows:(data??[]) as unknown as Record<string,unknown>[],count:count??0,columns};
 }
 if(['invoices','revenue','receivables'].includes(filters.kind)){
  const dateColumn=filters.kind==='receivables'?'due_date':'invoice_date';
  let query=supabase.from('invoice_balances').select(columns.join(','),{count:'exact'}).eq('organization_id',organizationId).order(dateColumn,{ascending:false}).range(offset,offset+limit-1);
  if(filters.from)query=query.gte(dateColumn,filters.from);
  if(filters.to)query=query.lte(dateColumn,filters.to);
  if(filters.customer)query=query.eq('customer_id',filters.customer);
  if(filters.status)query=query.eq('display_status',filters.status);
  if(filters.kind!=='invoices')query=query.eq('status','issued');
  if(filters.kind==='receivables')query=query.gt('outstanding',0);
  const {data,count,error}=await query;if(error)throw error;
  return {rows:(data??[]) as unknown as Record<string,unknown>[],count:count??0,columns};
 }
 let query=supabase.from('trip_contribution').select(columns.join(','),{count:'exact'}).eq('organization_id',organizationId).order('planned_departure',{ascending:false}).range(offset,offset+limit-1);
 if(filters.from)query=query.gte('planned_departure',`${filters.from}T00:00:00+05:30`);
 if(filters.to)query=query.lte('planned_departure',`${filters.to}T23:59:59+05:30`);
 if(filters.status)query=query.eq('status',filters.status);
 if(filters.vehicle)query=query.eq('vehicle_id',filters.vehicle);
 if(filters.customer){
  const {data:bookings,count:bookingCount,error:bookingError}=await supabase.from('bookings').select('id',{count:'exact'}).eq('organization_id',organizationId).eq('customer_id',filters.customer).limit(5000);
  if(bookingError)throw bookingError;
  if((bookingCount??0)>5000)throw new Error('Customer trip filter exceeds 5,000 bookings');
  const ids=(bookings??[]).map(row=>row.id);
  const {data:allocations,count:allocationCount,error:allocationError}=ids.length?await supabase.from('trip_bookings').select('trip_id',{count:'exact'}).eq('organization_id',organizationId).in('booking_id',ids).eq('status','active').limit(5000):{data:[],count:0,error:null};
  if(allocationError)throw allocationError;
  if((allocationCount??0)>5000)throw new Error('Customer trip filter exceeds 5,000 allocations');
  const tripIds=[...new Set((allocations??[]).map(row=>row.trip_id))];
  query=query.in('trip_id',tripIds.length?tripIds:['00000000-0000-0000-0000-000000000000']);
 }
 const {data,count,error}=await query;if(error)throw error;
 return {rows:(data??[]) as unknown as Record<string,unknown>[],count:count??0,columns};
}
