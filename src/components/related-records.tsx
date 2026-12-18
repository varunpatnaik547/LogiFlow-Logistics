'use client';
import { useActionState } from 'react';
import { saveRelated, type RelatedState } from '@/app/related-actions';
const initial:RelatedState={error:null,success:null};
type Kind='customer_addresses'|'vehicle_maintenance';
const fields:Record<Kind,{name:string;label:string;type?:string;required?:boolean;options?:string[]}[]>={
 customer_addresses:[{name:'label',label:'Label',required:true},{name:'address',label:'Address',required:true},{name:'city',label:'City',required:true},{name:'state',label:'State',required:true},{name:'pin_code',label:'PIN code'}],
 vehicle_maintenance:[{name:'service_type',label:'Service type',required:true},{name:'scheduled_on',label:'Scheduled date',type:'date',required:true},{name:'serviced_on',label:'Completed date',type:'date'},{name:'odometer_km',label:'Odometer (km)',type:'number'},{name:'cost',label:'Cost (INR)',type:'number',required:true},{name:'status',label:'Status',options:['scheduled','completed','cancelled']},{name:'notes',label:'Notes'}],
};
export function RelatedForm({kind,parentId,record}:{kind:Kind;parentId:string;record?:Record<string,unknown>}){
 const [state,action,pending]=useActionState(saveRelated,initial);
 return <form action={action} className="border-t mt-4 pt-4"><input type="hidden" name="kind" value={kind}/><input type="hidden" name="parent_id" value={parentId}/>{record?.id ? <input type="hidden" name="id" value={String(record.id)}/> : null}<p className="font-medium mb-2">{record?'Edit':'Add'} {kind==='customer_addresses'?'shipping address':'service record'}</p><div className="grid sm:grid-cols-3 gap-3">{fields[kind].map(f=><label className="text-sm" key={f.name}>{f.label}{f.options?<select name={f.name} defaultValue={String(record?.[f.name]??f.options[0])}>{f.options.map(o=><option key={o} value={o}>{o}</option>)}</select>:<input name={f.name} type={f.type??'text'} required={f.required} defaultValue={String(record?.[f.name]??(f.name==='cost'?'0':''))} min={f.type==='number'?'0':undefined} step={f.type==='number'?'0.01':undefined}/>}</label>)}</div><button className="btn mt-3" disabled={pending}>{pending?'Saving…':'Save'}</button>{state.error&&<p role="alert" className="text-red-700 mt-2">{state.error}</p>}{state.success&&<p role="status" className="text-green-700 mt-2">{state.success}</p>}</form>;
}
