import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { requireUser } from '@/lib/auth';
import { can, type Role } from '@/lib/permissions';
const safe=(value:unknown)=>String(value??'—').replace(/[\r\n\t]/g,' ').slice(0,180);
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 const {supabase,user}=await requireUser();const id=(await params).id;
 if(!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id))return new Response('Not found',{status:404});
 const {data:profile}=await supabase.from('profiles').select('active_organization_id').eq('id',user.id).single();
 const organizationId=profile?.active_organization_id;
 if(!organizationId)return new Response('Not found',{status:404});
 const {data:membership}=await supabase.from('organization_members').select('role,status').eq('organization_id',organizationId).eq('user_id',user.id).single();
 if(!membership||membership.status!=='active')return new Response('Not found',{status:404});
 if(!can(membership.role as Role,'bookings.read')){
  if(membership.role!=='customer')return new Response('Not found',{status:404});
  const {data:allowed,error:checkError}=await supabase.rpc('customer_can_download_lr',{p_org:organizationId,p_lr:id});
  if(checkError||!allowed)return new Response('Not found',{status:404});
 }
 const [{data:lr},{data:org}]=await Promise.all([supabase.from('lorry_receipts').select('*').eq('organization_id',organizationId).eq('id',id).single(),supabase.from('organizations').select('name,city,state,phone').eq('id',organizationId).single()]);
 if(!lr)return new Response('Not found',{status:404});
 const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);const bytes=await readFile(path.join(process.cwd(),'assets/fonts/NotoSansDevanagari-Regular.ttf'));const font=await pdf.embedFont(bytes);const page=pdf.addPage([595,842]);
 let y=790;const draw=(label:string,value:unknown,size=11)=>{page.drawText(`${label}: ${safe(value)}`,{x:48,y,size,font,color:rgb(.12,.18,.22),maxWidth:500});y-=28;};
 page.drawText('Lorry Receipt',{x:48,y,size:22,font,color:rgb(.02,.38,.38)});y-=45;
 draw('Organization',org?.name);draw('Location',`${org?.city??''}, ${org?.state??''}`);draw('LR number',lr.lr_number);draw('Version',lr.version);draw('Date',lr.lr_date);draw('Status',lr.status.toUpperCase());draw('Consignor',lr.consignor);draw('Consignee',lr.consignee);draw('Customer',lr.customer_name);draw('Vehicle',lr.vehicle_number);draw('Route',`${lr.origin} → ${lr.destination}`);draw('Material',lr.material_description);draw('Quantity',lr.quantity);draw('Weight kg',lr.weight_kg);draw('Freight INR',lr.freight_amount);draw('Payment terms',lr.payment_terms);draw('E-way reference',lr.eway_bill_reference);draw('Remarks',lr.remarks);
 page.drawText('Operational record. Verify legal and tax suitability before external use.',{x:48,y:50,size:8,font,color:rgb(.4,.4,.4)});
 const output=await pdf.save();return new Response(Buffer.from(output),{headers:{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${lr.lr_number.replace(/[^a-zA-Z0-9_-]/g,'_')}.pdf"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
