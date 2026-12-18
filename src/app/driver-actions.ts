'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';
const uuid=z.uuid();
const amount=z.string().regex(/^\d+(?:\.\d{1,2})?$/);
const quantity=z.string().regex(/^\d+(?:\.\d{1,3})?$/);
const imageSignatures:Record<string,(b:Uint8Array)=>boolean>={
 'image/png':b=>b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v),
 'image/jpeg':b=>b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255,
 'image/webp':b=>b.length>=12&&String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP',
};
const signatures={...imageSignatures,'application/pdf':(b:Uint8Array)=>b.length>=5&&String.fromCharCode(...b.slice(0,5))==='%PDF-'};
function safeName(name:string){return name.replace(/[^A-Za-z0-9._-]/g,'_').slice(0,100)||'evidence';}
export async function linkDriverAccount(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const driverId=uuid.parse(form.get('driver_id'));
 const userRaw=String(form.get('user_id')??'');const userId=userRaw?uuid.parse(userRaw):null;
 const {error}=await supabase.rpc('link_driver_user',{p_org:organizationId,p_driver:driverId,p_user:userId});
 if(error)redirect('/driver-links?error=link');revalidatePath('/driver-links');redirect('/driver-links?success=1');
}
export async function driverTransition(form:FormData){
 const {supabase,organizationId}=await requireMembership('driver.trips.read');const tripId=uuid.parse(form.get('trip_id'));const next=z.enum(['dispatched','in_transit','arrived','unloading','delivered']).parse(form.get('next'));
 const note=z.string().trim().max(500).parse(form.get('note')??'');
 const {error}=await supabase.rpc('driver_transition_trip',{p_org:organizationId,p_trip:tripId,p_next:next,p_note:note||null});
 if(error)redirect(`/driver/trips/${tripId}?error=status`);revalidatePath(`/driver/trips/${tripId}`);redirect(`/driver/trips/${tripId}`);
}
export type EvidenceState={error:string|null;success:string|null};
export async function submitExpenseWithReceipt(_previous:EvidenceState,form:FormData):Promise<EvidenceState>{
 const {supabase,organizationId}=await requireMembership('driver.trips.read');
 const parsed=z.object({trip_id:uuid,category:z.enum(['diesel','toll','driver_allowance','food','parking','loading','unloading','repairs','highway_charges','detention','other']),amount,expense_date:z.iso.date(),payment_method:z.enum(['cash','upi','card','bank_transfer','company_account']),notes:z.string().trim().max(1000)}).safeParse(Object.fromEntries(form));
 if(!parsed.success)return{error:'Check expense details.',success:null};
 const file=form.get('receipt');if(!(file instanceof File)||file.size<1||file.size>10485760||!(file.type in signatures))return{error:'Choose a PDF or image up to 10 MB.',success:null};
 const bytes=new Uint8Array(await file.arrayBuffer());if(!signatures[file.type as keyof typeof signatures](bytes))return{error:'File content does not match its type.',success:null};
 const id=crypto.randomUUID(),path=`${organizationId}/${parsed.data.trip_id}/${id}/${safeName(file.name)}`;
 const {error:uploadError}=await supabase.storage.from('driver-evidence').upload(path,bytes,{contentType:file.type,upsert:false});
 if(uploadError)return{error:'Receipt upload failed. Check trip assignment.',success:null};
 const {error}=await supabase.rpc('submit_driver_expense',{p_org:organizationId,p_trip:parsed.data.trip_id,p_expense:id,p_data:{...parsed.data,receipt_path:path}});
 if(error){await supabase.storage.from('driver-evidence').remove([path]);return{error:'Expense could not be submitted.',success:null};}
 revalidatePath(`/driver/trips/${parsed.data.trip_id}`);return{error:null,success:'Expense submitted.'};
}
export async function submitPod(_previous:EvidenceState,form:FormData):Promise<EvidenceState>{
 const {supabase,organizationId}=await requireMembership('driver.trips.read');
 const parsed=z.object({trip_id:uuid,allocation_id:uuid,receiver_name:z.string().trim().min(2).max(160),receiver_acknowledged:z.literal('yes'),delivery_date:z.iso.date(),delivered_quantity:quantity,damaged_quantity:quantity,missing_quantity:quantity,notes:z.string().trim().max(1000)}).safeParse(Object.fromEntries(form));
 if(!parsed.success)return{error:'Check proof of delivery details.',success:null};
 const file=form.get('image');if(!(file instanceof File)||file.size<1||file.size>10485760||!(file.type in imageSignatures))return{error:'Choose a JPG, PNG or WebP image up to 10 MB.',success:null};
 const bytes=new Uint8Array(await file.arrayBuffer());if(!imageSignatures[file.type](bytes))return{error:'Image content does not match its type.',success:null};
 const id=crypto.randomUUID(),path=`${organizationId}/${parsed.data.trip_id}/${id}/${safeName(file.name)}`;
 const {error:uploadError}=await supabase.storage.from('driver-evidence').upload(path,bytes,{contentType:file.type,upsert:false});
 if(uploadError)return{error:'Image upload failed. Check trip assignment.',success:null};
 const {error}=await supabase.rpc('submit_driver_pod',{p_org:organizationId,p_trip:parsed.data.trip_id,p_pod:id,p_allocation:parsed.data.allocation_id,p_data:{...parsed.data,receiver_acknowledged:true,image_path:path,mime_type:file.type,size_bytes:file.size}});
 if(error){await supabase.storage.from('driver-evidence').remove([path]);return{error:'Proof of delivery could not be submitted.',success:null};}
 revalidatePath(`/driver/trips/${parsed.data.trip_id}`);return{error:null,success:'Proof of delivery submitted.'};
}
export async function reviewPod(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const podId=uuid.parse(form.get('pod_id'));const tripId=uuid.parse(form.get('trip_id'));const approve=String(form.get('decision'))==='approve';const reason=z.string().trim().max(500).parse(form.get('reason')??'');
 if(!approve&&reason.length<5)redirect(`/trips/${tripId}?error=pod`);
 const {error}=await supabase.rpc('review_driver_pod',{p_org:organizationId,p_pod:podId,p_approve:approve,p_reason:reason||null});
 if(error)redirect(`/trips/${tripId}?error=pod`);revalidatePath(`/trips/${tripId}`);redirect(`/trips/${tripId}`);
}
