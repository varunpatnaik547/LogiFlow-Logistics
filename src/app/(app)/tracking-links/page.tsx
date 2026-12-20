import { requireMembership } from '@/lib/auth';
import { TrackingLinkForm } from '@/components/tracking-link-form';
import { revokeTrackingLink } from '@/app/tracking-actions';

export default async function TrackingLinks({searchParams}:{searchParams:Promise<{error?:string;revoked?:string}>}){
 const {supabase,organizationId,role}=await requireMembership('bookings.write');
 if(!['owner','operations_manager'].includes(role))return <p>Manager access required.</p>;
 const query=await searchParams;
 const [{data:bookings},{data:links}]=await Promise.all([
  supabase.from('bookings').select('id,booking_number').eq('organization_id',organizationId).neq('status','cancelled').order('created_at',{ascending:false}).limit(500),
  supabase.from('public_tracking_links').select('id,booking_id,expires_at,revoked_at,total_views,created_at').eq('organization_id',organizationId).order('created_at',{ascending:false}).limit(200),
 ]);
 const names=new Map((bookings??[]).map(b=>[b.id,b.booking_number]));
 return <><h1 className="text-3xl font-bold">Public tracking links</h1><p className="text-slate-600 mt-2">Links show only simplified shipment status and expected delivery. Raw tokens are never stored and cannot be shown again.</p>{query.error&&<p role="alert" className="text-red-700 mt-3">Could not revoke this link.</p>}{query.revoked&&<p role="status" className="text-green-700 mt-3">Link revoked.</p>}<div className="mt-6"><TrackingLinkForm bookings={bookings??[]}/></div><section className="mt-8 space-y-3"><h2 className="text-xl font-semibold">Recent links</h2>{links?.map(link=><article key={link.id} className="card p-4 text-sm flex flex-wrap justify-between gap-3"><div><strong>{names.get(link.booking_id)??'Booking'}</strong><p>Expires {new Date(link.expires_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} · {link.total_views} views · {link.revoked_at?'Revoked':'Active'}</p></div>{!link.revoked_at&&<form action={revokeTrackingLink}><input type="hidden" name="id" value={link.id}/><button className="text-red-700">Revoke</button></form>}</article>)}{!links?.length&&<p className="text-slate-500">No tracking links yet.</p>}</section></>;
}
