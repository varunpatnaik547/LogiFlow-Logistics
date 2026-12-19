import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {PDFDocument,rgb,type PDFPage} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {z} from 'zod';
import {requireMembership} from '@/lib/auth';

const safe=(value:unknown,max=120)=>String(value??'—').replace(/[\r\n\t]/g,' ').slice(0,max);
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 const {supabase,organizationId}=await requireMembership('finance.read');
 const parsed=z.uuid().safeParse((await params).id);if(!parsed.success)return new Response('Not found',{status:404});
 const [{data:invoice},{data:balance},{data:lines},{data:org}]=await Promise.all([
  supabase.from('freight_invoices').select('id,invoice_number,customer_id,invoice_date,due_date,subtotal,additional_charges,discount,tax_rule_name,tax_treatment,tax_rate_percent,tax_amount,total,status,cancel_reason').eq('organization_id',organizationId).eq('id',parsed.data).single(),
  supabase.from('invoice_balances').select('amount_paid,credit_total,outstanding,display_status').eq('organization_id',organizationId).eq('id',parsed.data).single(),
  supabase.from('freight_invoice_lines').select('description,amount,status').eq('organization_id',organizationId).eq('invoice_id',parsed.data).order('created_at').limit(100),
  supabase.from('organizations').select('name,city,state,phone').eq('id',organizationId).single(),
 ]);
 if(!invoice||!balance)return new Response('Not found',{status:404});
 const {data:customer}=await supabase.from('customers').select('company_name,billing_address,city,state,pin_code,gstin').eq('organization_id',organizationId).eq('id',invoice.customer_id).single();
 const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);const font=await pdf.embedFont(await readFile(path.join(process.cwd(),'assets/fonts/NotoSansDevanagari-Regular.ttf')));
 let page:PDFPage=pdf.addPage([595,842]);let y=790;let started=false;const ink=rgb(.10,.17,.21),teal=rgb(.02,.38,.38);
 const addPage=()=>{if(started)page=pdf.addPage([595,842]);started=true;y=790;page.drawText('LogiFlow · Freight invoice',{x:42,y:816,size:10,font,color:teal});page.drawText(`Page ${pdf.getPageCount()}`,{x:505,y:816,size:9,font,color:ink});};
 const line=(label:string,value:unknown,size=10)=>{if(y<75)addPage();page.drawText(`${label}: ${safe(value)}`,{x:42,y,size,font,color:ink,maxWidth:510});y-=22;};
 addPage();page.drawText('Freight invoice',{x:42,y,size:22,font,color:teal});y-=38;
 line('Invoice',invoice.invoice_number);line('Status',balance.display_status.toUpperCase());line('Invoice date',invoice.invoice_date);line('Due date',invoice.due_date);
 line('Organization',org?.name);line('Office',`${org?.city??''}, ${org?.state??''}`);line('Phone',org?.phone);
 y-=7;line('Bill to',customer?.company_name);line('Billing address',customer?.billing_address,9);line('City / state',`${customer?.city??''}, ${customer?.state??''} ${customer?.pin_code??''}`);line('Customer GSTIN',customer?.gstin);
 y-=8;line('Tax rule',`${invoice.tax_rule_name} · ${invoice.tax_treatment.replaceAll('_',' ')} · ${invoice.tax_rate_percent}%`);
 for(const item of lines??[]){if(y<130)addPage();page.drawText(safe(item.description,95),{x:42,y,size:9,font,color:ink,maxWidth:410});page.drawText(`INR ${safe(item.amount,30)}`,{x:455,y,size:9,font,color:ink,maxWidth:100});y-=18;}
 y-=12;line('Freight subtotal INR',invoice.subtotal);line('Additional charges INR',invoice.additional_charges);line('Discount INR',invoice.discount);line('Tax INR',invoice.tax_amount);line('Total INR',invoice.total);line('Amount paid INR',balance.amount_paid);line('Credit notes INR',balance.credit_total);line('Outstanding INR',balance.outstanding);
 if(invoice.tax_treatment==='reverse_charge')line('Tax note','Reverse charge configured; tax payable by recipient where applicable.',9);
 if(invoice.status==='cancelled')line('Cancellation',invoice.cancel_reason,9);
 if(y<90)addPage();page.drawText('Review tax treatment and wording with a qualified accountant before external use.',{x:42,y:50,size:8,font,color:rgb(.4,.4,.4),maxWidth:510});
 const bytes=await pdf.save();return new Response(Buffer.from(bytes),{headers:{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${invoice.invoice_number.replace(/[^a-zA-Z0-9_-]/g,'_')}.pdf"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
