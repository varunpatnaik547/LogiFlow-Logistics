import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMembership } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { masterKinds, masterKey, masterTitles, type MasterKind } from '@/lib/master-data';
import { MasterForm } from '@/components/master-form';
import { deleteMaster } from '@/app/master-actions';
import { MasterDocuments } from '@/components/master-documents';
import { RelatedForm } from '@/components/related-records';
import { deleteRelated } from '@/app/related-actions';
import { CustomerImport } from '@/components/customer-import';
import { documentExpiryWindow } from '@/lib/date-window';

type Search = { edit?: string; q?: string; status?: string };
export default async function MasterPage({ params, searchParams }: { params: Promise<{kind:string}>; searchParams: Promise<Search> }) {
 const kind=(await params).kind as MasterKind;
 if(!masterKinds.includes(kind))notFound();
 const {supabase,organizationId,role}=await requireMembership(kind==='branches'?'organization.read':'masters.read');
 const search=await searchParams;
 const q=(search.q??'').trim().slice(0,100);
 const status=(search.status??'').trim().slice(0,30);
 let query=supabase.from(kind).select('*').eq('organization_id',organizationId).order('created_at',{ascending:false}).limit(100);
 if(q)query=query.ilike(masterKey[kind],`%${q.replaceAll('%','\\%').replaceAll('_','\\_')}%`);
 if(status&&kind!=='branches')query=query.eq('status',status);
 const {data:records,error}=await query;
 if(error)throw new Error('Could not load records.');
 const edit=search.edit;
 const {data:selected}=edit?await supabase.from(kind).select('*').eq('organization_id',organizationId).eq('id',edit).single():{data:null};
 const write=can(role,kind==='branches'?'branches.manage':'masters.write');
 const entity=kind==='customers'?'customer':kind==='drivers'?'driver':kind==='vehicles'?'vehicle':kind==='transport_vendors'?'vendor':null;
 const {data:rawDocuments}=entity&&selected?await supabase.from('master_documents').select('id,original_name,document_type,storage_path,issued_on,expires_on').eq('organization_id',organizationId).eq(`${entity}_id`,selected.id).order('created_at',{ascending:false}):{data:[]};
 const {today,soon}=documentExpiryWindow();
 const documents=await Promise.all((rawDocuments??[]).map(async d=>({...d,url:(await supabase.storage.from('master-documents').createSignedUrl(d.storage_path,60)).data?.signedUrl??null})));
 const relatedKind=kind==='customers'?'customer_addresses':kind==='vehicles'?'vehicle_maintenance':null;
 const {data:related}=relatedKind&&selected?await supabase.from(relatedKind).select('*').eq('organization_id',organizationId).eq(relatedKind==='customer_addresses'?'customer_id':'vehicle_id',selected.id).order('created_at',{ascending:false}):{data:[]};
 return <>
  <h1 className="text-3xl font-bold">{masterTitles[kind]}</h1><p className="text-slate-500 mt-2">Records for the active organization.</p>
  <form className="card p-4 mt-5 flex flex-wrap gap-3 items-end" method="get"><label className="text-sm flex-1 min-w-48">Search<input name="q" defaultValue={q} placeholder={`Search ${masterTitles[kind].toLowerCase()}`}/></label>{kind!=='branches'&&<label className="text-sm">Status<select name="status" defaultValue={status}><option value="">All</option>{(kind==='drivers'?['available','assigned','on_trip','on_leave','inactive']:kind==='vehicles'?['available','reserved','on_trip','maintenance','out_of_service','inactive']:['active','inactive']).map(s=><option key={s} value={s}>{s.replaceAll('_',' ')}</option>)}</select></label>}<button className="btn">Filter</button>{kind==='customers'&&<Link className="text-teal-700 text-sm self-center" href="/api/customers/export">Export CSV</Link>}</form>
  {write&&<MasterForm key={selected?.id??'new'} kind={kind} record={selected??undefined}/>}
  <section className="card p-5 mt-6"><h2 className="font-semibold mb-4">Saved records</h2>{records?.length?records.map(row=><div key={row.id} className="border-t py-3 flex items-center justify-between gap-3"><div><p className="font-medium">{String(row[masterKey[kind]])}</p><p className="text-xs text-slate-500">{String(row.status??row.city??'')}</p></div><div className="flex gap-3 items-center"><Link className="text-teal-700 text-sm" href={`/masters/${kind}?edit=${row.id}`}>Details</Link>{write&&<form action={deleteMaster}><input type="hidden" name="kind" value={kind}/><input type="hidden" name="id" value={row.id}/><button className="text-red-700 text-sm">Delete</button></form>}</div></div>):<p className="text-slate-500">No matching records.</p>}</section>
  {relatedKind&&selected&&<section className="card p-5 mt-6"><h2 className="font-semibold">{relatedKind==='customer_addresses'?'Shipping addresses':'Maintenance and service history'}</h2>{related?.map(row=><div key={row.id} className="border-t py-3 mt-3 text-sm"><p className="font-medium">{String(row.label??row.service_type)}</p><p className="text-slate-500">{relatedKind==='customer_addresses'?`${row.address}, ${row.city}, ${row.state}`:`${row.status} · scheduled ${row.scheduled_on} · INR ${row.cost}`}</p>{write&&<><RelatedForm kind={relatedKind} parentId={selected.id} record={row}/><form action={deleteRelated} className="mt-2"><input type="hidden" name="kind" value={relatedKind}/><input type="hidden" name="id" value={row.id}/><button className="text-red-700">Delete</button></form></>}</div>)}{write&&<RelatedForm kind={relatedKind} parentId={selected.id}/>}</section>}
  {entity&&selected&&<MasterDocuments entity={entity} id={selected.id} documents={documents} writable={write} today={today} soon={soon}/>}
  {kind==='customers'&&write&&<CustomerImport/>}
 </>;
}
