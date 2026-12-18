'use client';
import { useActionState } from 'react';
import { saveMaster, type MasterState } from '@/app/master-actions';
import { masterFields, type MasterKind } from '@/lib/master-data';
const initial: MasterState = { error: null, success: null };
export function MasterForm({ kind, record }: { kind: MasterKind; record?: Record<string, unknown> }) {
 const [state, action, pending] = useActionState(saveMaster, initial);
 return <form action={action} className="card p-5 mt-5"><input type="hidden" name="kind" value={kind}/>{record?.id ? <input type="hidden" name="id" value={String(record.id)}/> : null}<h2 className="font-semibold mb-4">{record ? 'Edit record' : 'New record'}</h2><div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{masterFields[kind].map(field => <label key={field.name} className="text-sm">{field.label}{field.options ? <select name={field.name} defaultValue={String(record?.[field.name] ?? field.options[0])}>{field.options.map(value => <option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select> : <input name={field.name} type={field.type ?? 'text'} required={field.required} defaultValue={String(record?.[field.name] ?? '')} min={field.type === 'number' ? '0' : undefined} step={field.type === 'number' ? '0.01' : undefined}/>}</label>)}</div><button className="btn mt-4" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>{state.error && <p role="alert" className="text-red-700 mt-2">{state.error}</p>}{state.success && <p role="status" className="text-green-700 mt-2">{state.success}</p>}</form>;
}
