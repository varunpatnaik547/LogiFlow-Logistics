'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';

export type TrackingLinkState={error:string|null;url:string|null};
export async function createTrackingLink(_previous:TrackingLinkState,form:FormData):Promise<TrackingLinkState>{
 const {supabase,organizationId,role}=await requireMembership('bookings.write');
 if(!['owner','operations_manager'].includes(role))return {error:'Manager access required.',url:null};
 const input=z.object({booking_id:z.uuid(),minutes:z.coerce.number().int().min(1).max(43200)}).safeParse(Object.fromEntries(form));
 if(!input.success)return {error:'Choose a booking and expiry from 1 minute to 30 days.',url:null};
 const {data,error}=await supabase.rpc('create_public_tracking_link',{p_org:organizationId,p_booking:input.data.booking_id,p_minutes:input.data.minutes});
 const result=Array.isArray(data)?data[0]:null;
 if(error||!result?.token)return {error:'Could not create tracking link.',url:null};
 revalidatePath('/tracking-links');
 return {error:null,url:`${process.env.NEXT_PUBLIC_APP_URL||'http://localhost:3000'}/track/${result.token}`};
}
export async function revokeTrackingLink(form:FormData){
 const {supabase,organizationId,role}=await requireMembership('bookings.write');
 if(!['owner','operations_manager'].includes(role))redirect('/forbidden');
 const id=z.uuid().safeParse(form.get('id'));
 if(!id.success)redirect('/tracking-links?error=invalid');
 const {error}=await supabase.rpc('revoke_public_tracking_link',{p_org:organizationId,p_link:id.data});
 if(error)redirect('/tracking-links?error=revoke');
 revalidatePath('/tracking-links');redirect('/tracking-links?revoked=1');
}
