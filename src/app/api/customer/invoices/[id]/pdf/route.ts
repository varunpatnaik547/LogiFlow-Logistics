import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';

const invoiceSchema=z.object({invoice_number:z.string(),invoice_date:z.string(),due_date:z.string(),subtotal:z.union([z.string(),z.number()]),additional_charges:z.union([z.string(),z.number()]),discount:z.union([z.string(),z.number()]),tax_amount:z.union([z.string(),z.number()]),total:z.union([z.string(),z.number()]),amount_paid:z.union([z.string(),z.number()]),credit_total:z.union([z.string(),z.number()]),outstanding:z.union([z.string(),z.number()]),display_status:z.string(),customer_name:z.string(),organization_name:z.string(),lines:z.array(z.object({description:z.string(),amount:z.union([z.string(),z.number()])})).max(100)});
const safe=(value:unknown)=>String(value??'').replace(/[\r\n\t]/g,' ').slice(0,120);
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 const {supabase,organizationId}=await requireMembership('customer.shipments.read');
 const id=z.uuid().safeParse((await params).id);if(!id.success)return new Response('Not found',{status:404});
 const {data,error}=await supabase.rpc('customer_invoice_pdf_data',{p_org:organizationId,p_invoice:id.data});
 if(error||!data)return new Response('Not found',{status:404});
 const parsed=invoiceSchema.safeParse(data);if(!parsed.success)return new Response('Document unavailable',{status:500});
 const invoice=parsed.data,pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);
 const font=await pdf.embedFont(await readFile(path.join(process.cwd(),'assets/fonts/NotoSansDevanagari-Regular.ttf')));
 const ink=rgb(.10,.17,.21),teal=rgb(.02,.38,.38);let page=pdf.addPage([595,842]),y=780;
 const line=(label:string,value:unknown)=>{if(y<75){page=pdf.addPage([595,842]);y=780;}page.drawText(`${label}: ${safe(value)}`,{x:42,y,size:10,font,color:ink,maxWidth:510});y-=23;};
 page.drawText('Freight invoice',{x:42,y,size:22,font,color:teal});y-=40;
 line('Invoice',invoice.invoice_number);line('Status',invoice.display_status);line('Issued',invoice.invoice_date);line('Due',invoice.due_date);
 line('Transport provider',invoice.organization_name);line('Customer',invoice.customer_name);y-=10;
 for(const item of invoice.lines)line(safe(item.description),`INR ${item.amount}`);
 y-=10;line('Subtotal INR',invoice.subtotal);line('Additional charges INR',invoice.additional_charges);line('Discount INR',invoice.discount);line('Tax INR',invoice.tax_amount);line('Total INR',invoice.total);line('Paid INR',invoice.amount_paid);line('Credit INR',invoice.credit_total);line('Outstanding INR',invoice.outstanding);
 const bytes=await pdf.save();return new Response(Buffer.from(bytes),{headers:{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${invoice.invoice_number.replace(/[^A-Za-z0-9_-]/g,'_')}.pdf"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
