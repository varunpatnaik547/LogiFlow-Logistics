import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMembership } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { masterKinds, masterKey, masterTitles, type MasterKind } from '@/lib/master-data';
import { MasterForm } from '@/components/master-form';
import { deleteMaster } from '@/app/master-actions';
import { MasterDocuments } from '@/components/master-documents';
export default async function MasterPage({ params, searchParams }: { params: Promise<{kind:string}>; searchParams: Promise<{edit?:string}> }) {
 const kind = (await params).kind as MasterKind;
 if (!masterKinds.includes(kind)) notFound();
 const { supabase, organizationId, role } = await requireMembership(kind === 'branches' ? 'organization.read' : 'masters.read');
 const { data: records, error } = await supabase.from(kind).select('*').eq('organization_id',organizationId).order('created_at',{ascending:false}).limit(100);
 if (error) throw new Error('Could not load records.');
 const edit = (await searchParams).edit;
 const selected = records?.find(row => row.id === edit);
 const write = can(role,kind === 'branches' ? 'branches.manage' : 'masters.write');
 const entity = kind === 'customers' ? 'customer' : kind === 'drivers' ? 'driver' : kind === 'vehicles' ? 'vehicle' : kind === 'transport_vendors' ? 'vendor' : null;
 const { data: rawDocuments } = entity && selected ? await supabase.from('master_documents').select('id,original_name,document_type,storage_path').eq('organization_id',organizationId).eq(`${entity}_id`,selected.id).order('created_at',{ascending:false}) : {data:[]};
 const documents = await Promise.all((rawDocuments ?? []).map(async d => ({id:d.id,original_name:d.original_name,document_type:d.document_type,url:(await supabase.storage.from('master-documents').createSignedUrl(d.storage_path,60)).data?.signedUrl ?? null})));
 return <><h1 className="text-3xl font-bold">{masterTitles[kind]}</h1><p className="text-slate-500 mt-2">Records for the active organization.</p>{write && <MasterForm kind={kind} record={selected}/>}<div className="card p-5 mt-6"><h2 className="font-semibold mb-4">Saved records</h2>{records?.length ? records.map(row => <div key={row.id} className="border-t py-3 flex items-center justify-between gap-3"><div><p className="font-medium">{String(row[masterKey[kind]])}</p><p className="text-xs text-slate-500">{String(row.status ?? row.city ?? '')}</p></div>{write && <div className="flex gap-3 items-center"><Link className="text-teal-700 text-sm" href={`/masters/${kind}?edit=${row.id}`}>Edit</Link><form action={deleteMaster}><input type="hidden" name="kind" value={kind}/><input type="hidden" name="id" value={row.id}/><button className="text-red-700 text-sm">Delete</button></form></div>}</div>) : <p className="text-slate-500">No records yet.</p>}</div>{entity && selected && <MasterDocuments entity={entity} id={selected.id} documents={documents} writable={write}/>}</>;
}
