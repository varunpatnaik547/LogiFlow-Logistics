import { requireUser } from '@/lib/auth';
import { can,type Role } from '@/lib/permissions';
export async function GET(_request:Request,{params}:{params:Promise<{type:string;id:string}>}){
 const {supabase,user}=await requireUser();const {type,id}=await params;if(!['pod','expense'].includes(type)||!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id))return new Response('Not found',{status:404});
 const {data:profile}=await supabase.from('profiles').select('active_organization_id').eq('id',user.id).single();const org=profile?.active_organization_id;if(!org)return new Response('Not found',{status:404});
 const {data:member}=await supabase.from('organization_members').select('role,status').eq('organization_id',org).eq('user_id',user.id).single();if(!member||member.status!=='active'||!(can(member.role as Role,'trips.read')||can(member.role as Role,'driver.trips.read')))return new Response('Not found',{status:404});
 const table=type==='pod'?'proof_of_delivery':'trip_expenses';const field=type==='pod'?'image_path':'receipt_path';
 const {data:row}=await supabase.from(table).select(field).eq('organization_id',org).eq('id',id).single();const path=(row as Record<string,string|null>|null)?.[field];if(!path)return new Response('Not found',{status:404});
 const {data,error}=await supabase.storage.from('driver-evidence').createSignedUrl(path,60);if(error||!data?.signedUrl)return new Response('Not found',{status:404});
 return new Response(null,{status:302,headers:{Location:data.signedUrl,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
