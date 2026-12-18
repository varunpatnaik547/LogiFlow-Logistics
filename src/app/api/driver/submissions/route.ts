import { z } from 'zod';
import { supabaseServer } from '@/lib/supabase/server';
const uuid=z.uuid();
const coordinate=z.string().regex(/^-?\d+(?:\.\d{1,6})?$/);
const amount=z.string().regex(/^\d+(?:\.\d{1,2})?$/);
const schema=z.discriminatedUnion('type',[
 z.object({type:z.literal('location'),trip_id:uuid,key:uuid,latitude:coordinate,longitude:coordinate,accuracy:z.union([z.literal(''),coordinate]),speed:z.union([z.literal(''),coordinate]).optional(),heading:z.union([z.literal(''),coordinate]).optional(),source:z.enum(['manual','browser_permission'])}),
 z.object({type:z.literal('issue'),trip_id:uuid,key:uuid,description:z.string().trim().min(5).max(1000)}),
 z.object({type:z.literal('expense'),trip_id:uuid,key:uuid,category:z.enum(['diesel','toll','driver_allowance','food','parking','loading','unloading','repairs','highway_charges','detention','other']),amount,expense_date:z.iso.date(),payment_method:z.enum(['cash','upi','card','bank_transfer','company_account']),notes:z.string().trim().max(1000)}),
]);
export async function POST(request:Request){
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'Invalid origin'},{status:403});
 if(!request.headers.get('content-type')?.startsWith('application/json'))return Response.json({error:'JSON required'},{status:415});
 if(Number(request.headers.get('content-length')||0)>16384)return Response.json({error:'Submission too large'},{status:413});
 const supabase=await supabaseServer();const {data:{user}}=await supabase.auth.getUser();if(!user)return Response.json({error:'Authentication required'},{status:401});
 const {data:profile}=await supabase.from('profiles').select('active_organization_id').eq('id',user.id).single();const organizationId=profile?.active_organization_id;if(!organizationId)return Response.json({error:'Organization required'},{status:403});
 const {data:member}=await supabase.from('organization_members').select('role,status').eq('organization_id',organizationId).eq('user_id',user.id).single();if(member?.role!=='driver'||member.status!=='active')return Response.json({error:'Driver access required'},{status:403});
 const raw=await request.json().catch(()=>null);const parsed=schema.safeParse(raw);if(!parsed.success)return Response.json({error:'Invalid submission'},{status:400});
 const v=parsed.data;let result;
 if(v.type==='location')result=await supabase.rpc('record_driver_location',{p_org:organizationId,p_trip:v.trip_id,p_lat:v.latitude,p_lng:v.longitude,p_accuracy:v.accuracy||null,p_source:v.source,p_key:v.key,p_speed:v.speed||null,p_heading:v.heading||null});
 else if(v.type==='issue')result=await supabase.rpc('report_driver_issue',{p_org:organizationId,p_trip:v.trip_id,p_issue:v.key,p_description:v.description});
 else result=await supabase.rpc('submit_driver_expense',{p_org:organizationId,p_trip:v.trip_id,p_expense:v.key,p_data:{category:v.category,amount:v.amount,expense_date:v.expense_date,payment_method:v.payment_method,notes:v.notes}});
 if(result.error)return Response.json({error:result.error.message},{status:400});
 return Response.json({id:result.data},{headers:{'Cache-Control':'no-store'}});
}
