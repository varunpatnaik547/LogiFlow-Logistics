import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';
const entities = z.enum(['customer','driver','vehicle','vendor']);
const tableFor = { customer: 'customers', driver: 'drivers', vehicle: 'vehicles', vendor: 'transport_vendors' } as const;
const kindFor = { customer: 'customers', driver: 'drivers', vehicle: 'vehicles', vendor: 'transport_vendors' } as const;
const signatures: Record<string,(bytes:Uint8Array)=>boolean> = {
 'application/pdf': b => b.length >= 5 && String.fromCharCode(...b.slice(0,5)) === '%PDF-',
 'image/png': b => b.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v),
 'image/jpeg': b => b.length >= 3 && b[0]===255 && b[1]===216 && b[2]===255,
 'image/webp': b => b.length >= 12 && String.fromCharCode(...b.slice(0,4))==='RIFF' && String.fromCharCode(...b.slice(8,12))==='WEBP',
};
export async function POST(request: NextRequest) {
 const origin = request.headers.get('origin');
 if (!origin || new URL(origin).host !== request.nextUrl.host) return NextResponse.json({error:'Invalid request origin.'},{status:403});
 const { supabase, organizationId, user } = await requireMembership('masters.write');
 const form = await request.formData();
 const entity = entities.safeParse(form.get('entity_type'));
 const id = z.uuid().safeParse(form.get('entity_id'));
 const file = form.get('file');
 const type = z.string().trim().min(2).max(80).safeParse(form.get('document_type'));
 if (!entity.success || !id.success || !type.success || !(file instanceof File) || file.size < 1 || file.size > 10485760 || !signatures[file.type]) return NextResponse.json({error:'Invalid document.'},{status:400});
 const bytes = new Uint8Array(await file.arrayBuffer());
 if (!signatures[file.type](bytes)) return NextResponse.json({error:'File content does not match its type.'},{status:400});
 const name = file.name.replace(/[^A-Za-z0-9._-]/g,'_').slice(0,100) || 'document';
 const { data: parent } = await supabase.from(tableFor[entity.data]).select('id').eq('organization_id',organizationId).eq('id',id.data).single();
 if (!parent) return NextResponse.json({error:'Record unavailable.'},{status:404});
 const documentId = crypto.randomUUID();
 const storagePath = `${organizationId}/${documentId}/${name}`;
 const { error: metadataError } = await supabase.from('master_documents').insert({ id: documentId, organization_id:organizationId, entity_type:entity.data, [`${entity.data}_id`]: id.data, document_type:type.data, storage_path:storagePath, original_name:name, mime_type:file.type, size_bytes:file.size, created_by:user.id });
 if (metadataError) return NextResponse.json({error:'Could not save document details.'},{status:400});
 const { error: uploadError } = await supabase.storage.from('master-documents').upload(storagePath,bytes,{contentType:file.type,upsert:false});
 if (uploadError) { await supabase.from('master_documents').delete().eq('organization_id',organizationId).eq('id',documentId); return NextResponse.json({error:'Upload failed.'},{status:400}); }
 return NextResponse.redirect(new URL(`/masters/${kindFor[entity.data]}?edit=${id.data}`,request.url),303);
}
