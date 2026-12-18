import Link from 'next/link';
import { requireMembership } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createTrip } from '@/app/operations-actions';
export default async function Trips({searchParams}:{searchParams:Promise<{error?:string}>}){
 const {supabase,organizationId,role}=await requireMembership('trips.read');
 const [{data:trips,error},{data:branches}]=await Promise.all([
  supabase.from('trips').select('id,trip_number,origin,destination,status,planned_departure,planned_arrival').eq('organization_id',organizationId).order('created_at',{ascending:false}).limit(100),
  supabase.from('branches').select('id,name').eq('organization_id',organizationId).order('name').limit(1000),
 ]);
 if(error)throw new Error('Could not load trips');const write=can(role,'trips.write');const query=await searchParams;
 return <><h1 className="text-3xl font-bold">Trips</h1><p className="text-slate-500 mt-2">Plan, assign and track freight movements.</p>{query.error&&<p role="alert" className="text-red-700 mt-3">Trip action failed. Check dates and details.</p>}
 {write&&<form action={createTrip} className="card p-5 mt-5"><h2 className="font-semibold mb-4">New trip</h2><p className="text-xs text-slate-500 mb-3">Schedule times are entered in Asia/Kolkata.</p><div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm"><label>Branch<select name="branch_id"><option value="">No branch</option>{branches?.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label>Origin<input name="origin" required/></label><label>Destination<input name="destination" required/></label><label>Planned departure<input name="planned_departure" type="datetime-local" required/></label><label>Planned arrival<input name="planned_arrival" type="datetime-local" required/></label><label>Estimated distance (km)<input name="estimated_distance_km" type="number" min="0" step="0.01"/></label></div><button className="btn mt-4">Create draft trip</button></form>}
 <section className="card p-5 mt-6"><h2 className="font-semibold mb-4">Recent trips</h2>{trips?.length?trips.map(t=><Link key={t.id} href={`/trips/${t.id}`} className="border-t py-3 flex justify-between gap-3"><span><strong>{t.trip_number}</strong> · {t.origin} → {t.destination}</span><span className="text-slate-500 text-sm">{t.status.replaceAll('_',' ')} · {new Date(t.planned_departure).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</span></Link>):<p className="text-slate-500">No trips yet.</p>}</section></>;
}
