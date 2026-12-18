'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';
export type RelatedState = { error: string | null; success: string | null };
const address = z.object({label:z.string().trim().min(2).max(80),address:z.string().trim().min(3).max(500),city:z.string().trim().min(2).max(80),state:z.string().trim().min(2).max(80),pin_code:z.union([z.literal(''),z.string().regex(/^\d{6}$/)])});
const maintenance = z.object({service_type:z.string().trim().min(2).max(120),scheduled_on:z.iso.date(),serviced_on:z.union([z.literal(''),z.iso.date()]),odometer_km:z.union([z.literal(''),z.coerce.number().min(0)]),cost:z.coerce.number().min(0).max(999999999999),status:z.enum(['scheduled','completed','cancelled']),notes:z.string().trim().max(1000)});
export async function saveRelated(_previous:RelatedState, form:FormData):Promise<RelatedState> {
 const kind=String(form.get('kind'));
 if(kind!=='customer_addresses' && kind!=='vehicle_maintenance') return {error:'Invalid record type.',success:null};
 const {supabase,organizationId,user}=await requireMembership('masters.write');
 const parentId=z.uuid().safeParse(form.get('parent_id'));
 const id=z.uuid().safeParse(form.get('id'));
 if(!parentId.success || (form.get('id') && !id.success)) return {error:'Invalid record ID.',success:null};
 let payload:Record<string,unknown>;
 if(kind==='customer_addresses'){
  const values=address.safeParse(Object.fromEntries(form));
  if(!values.success)return{error:'Check the address fields.',success:null};
  payload={...values.data,pin_code:values.data.pin_code||null,customer_id:parentId.data};
 }else{
  const values=maintenance.safeParse(Object.fromEntries(form));
  if(!values.success)return{error:'Check the service dates and amounts.',success:null};
  if((values.data.status==='completed')!==Boolean(values.data.serviced_on))return{error:'Completed service requires a completion date.',success:null};
  payload={...values.data,serviced_on:values.data.serviced_on||null,odometer_km:values.data.odometer_km||null,vehicle_id:parentId.data};
 }
 const {error}=id.success ? await supabase.from(kind).update(payload).eq('organization_id',organizationId).eq('id',id.data).select('id').single() : await supabase.from(kind).insert({...payload,organization_id:organizationId,created_by:user.id}).select('id').single();
 if(error) return {error:'Could not save this record.',success:null};
 revalidatePath(`/masters/${kind==='customer_addresses'?'customers':'vehicles'}?edit=${parentId.data}`);
 return {error:null,success:'Saved.'};
}
export async function deleteRelated(form:FormData){
 const kind=String(form.get('kind'));
 if(kind!=='customer_addresses' && kind!=='vehicle_maintenance') throw new Error('Invalid record type');
 const id=z.uuid().parse(form.get('id'));
 const {supabase,organizationId}=await requireMembership('masters.write');
 const {error}=await supabase.from(kind).delete().eq('organization_id',organizationId).eq('id',id);
 if(error) throw new Error('Could not delete record');
 revalidatePath(kind==='customer_addresses'?'/masters/customers':'/masters/vehicles');
}
