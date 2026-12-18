'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';
const entities=z.enum(['customer','driver','vehicle','vendor']);
const kindFor={customer:'customers',driver:'drivers',vehicle:'vehicles',vendor:'transport_vendors'} as const;
const signatures:Record<string,(bytes:Uint8Array)=>boolean>={
 'application/pdf':b=>b.length>=5&&String.fromCharCode(...b.slice(0,5))==='%PDF-',
 'image/png':b=>b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v),
 'image/jpeg':b=>b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255,
 'image/webp':b=>b.length>=12&&String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP',
};
export type DocumentState={error:string|null;success:string|null};
export async function uploadDocument(_previous:DocumentState,form:FormData):Promise<DocumentState>{
 const {supabase,organizationId,user}=await requireMembership('masters.write');
 const entity=entities.safeParse(form.get('entity_type'));
 const parentId=z.uuid().safeParse(form.get('entity_id'));
 const documentType=z.string().trim().min(2).max(80).safeParse(form.get('document_type'));
 const file=form.get('file');
 const issueRaw=String(form.get('issued_on')??''),expiryRaw=String(form.get('expires_on')??'');
 const date=z.union([z.literal(''),z.iso.date()]);
 if(!entity.success||!parentId.success||!documentType.success||!date.safeParse(issueRaw).success||!date.safeParse(expiryRaw).success||(issueRaw&&expiryRaw&&expiryRaw<issueRaw))return{error:'Check the document details and dates.',success:null};
 if(!(file instanceof File)||file.size<1||file.size>10485760||!signatures[file.type])return{error:'Choose a PDF or image up to 10 MB.',success:null};
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(!signatures[file.type](bytes))return{error:'File content does not match its type.',success:null};
 const {data:parent}=await supabase.from(kindFor[entity.data]).select('id').eq('organization_id',organizationId).eq('id',parentId.data).single();
 if(!parent)return{error:'Record unavailable.',success:null};
 const name=file.name.replace(/[^A-Za-z0-9._-]/g,'_').slice(0,100)||'document';
 const documentId=crypto.randomUUID(),storagePath=`${organizationId}/${documentId}/${name}`;
 const {error:metadataError}=await supabase.from('master_documents').insert({id:documentId,organization_id:organizationId,entity_type:entity.data,[`${entity.data}_id`]:parentId.data,document_type:documentType.data,storage_path:storagePath,original_name:name,mime_type:file.type,size_bytes:file.size,issued_on:issueRaw||null,expires_on:expiryRaw||null,created_by:user.id});
 if(metadataError)return{error:'Could not save document details.',success:null};
 const {error:uploadError}=await supabase.storage.from('master-documents').upload(storagePath,bytes,{contentType:file.type,upsert:false});
 if(uploadError){await supabase.from('master_documents').delete().eq('organization_id',organizationId).eq('id',documentId);return{error:'Upload failed.',success:null};}
 revalidatePath(`/masters/${kindFor[entity.data]}`);
 return{error:null,success:'Document uploaded.'};
}
export async function deleteDocument(form:FormData){
 const id=z.uuid().parse(form.get('id'));
 const {supabase,organizationId}=await requireMembership('masters.write');
 const {data:doc}=await supabase.from('master_documents').select('storage_path,entity_type').eq('organization_id',organizationId).eq('id',id).single();
 if(!doc)throw new Error('Document unavailable');
 const {error:storageError}=await supabase.storage.from('master-documents').remove([doc.storage_path]);
 if(storageError)throw new Error('Could not remove document file');
 const {error}=await supabase.from('master_documents').delete().eq('organization_id',organizationId).eq('id',id);
 if(error)throw new Error('Could not remove document record');
 const kind=kindFor[doc.entity_type as keyof typeof kindFor];
 revalidatePath(`/masters/${kind}`);
}
