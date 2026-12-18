import Link from 'next/link';
import { requireMembership } from '@/lib/auth';
import { documentExpiryWindow } from '@/lib/date-window';
const paths={customer:'customers',driver:'drivers',vehicle:'vehicles',vendor:'transport_vendors'} as const;
export default async function ExpiringDocuments(){
 const {supabase,organizationId}=await requireMembership('masters.read');
 const {today,soon:deadline}=documentExpiryWindow();
 const {data,error}=await supabase.from('master_documents').select('id,entity_type,customer_id,driver_id,vehicle_id,vendor_id,document_type,original_name,expires_on,storage_path').eq('organization_id',organizationId).not('expires_on','is',null).lte('expires_on',deadline).order('expires_on',{ascending:true}).limit(200);
 if(error)throw new Error('Could not load expiring documents');
 const documents=await Promise.all((data??[]).map(async doc=>({...doc,url:(await supabase.storage.from('master-documents').createSignedUrl(doc.storage_path,60)).data?.signedUrl??null})));
 return <><h1 className="text-3xl font-bold">Document expiry</h1><p className="text-slate-500 mt-2">Expired documents and those due within 30 days in this organization.</p><div className="card p-5 mt-6">{documents.length?documents.map(d=>{const entity=d.entity_type as keyof typeof paths;const id=entity==='customer'?d.customer_id:entity==='driver'?d.driver_id:entity==='vehicle'?d.vehicle_id:d.vendor_id;return <div key={d.id} className="border-t py-3 flex justify-between gap-3"><div><p className="font-medium">{d.document_type}: {d.original_name}</p><p className="text-sm text-slate-500">{d.expires_on} · {d.expires_on&&d.expires_on<today?'Expired':'Expiring soon'}</p></div><div className="flex gap-3 text-sm">{id&&<Link className="text-teal-700" href={`/masters/${paths[entity]}?edit=${id}`}>Record</Link>}{d.url&&<a className="text-teal-700" href={d.url} target="_blank" rel="noopener noreferrer">Open</a>}</div></div>}):<p className="text-slate-500">No documents expire within 30 days.</p>}</div></>;
}
