'use client';
import { useActionState } from 'react';
import { createTrackingLink, type TrackingLinkState } from '@/app/tracking-actions';

const initial:TrackingLinkState={error:null,url:null};
export function TrackingLinkForm({bookings}:{bookings:{id:string;booking_number:string}[]}){
 const [state,action,pending]=useActionState(createTrackingLink,initial);
 return <form action={action} className="card p-5 space-y-3"><h2 className="font-semibold">Create a tracking link</h2><label className="text-sm">Booking<select name="booking_id" required><option value="">Choose booking</option>{bookings.map(b=><option key={b.id} value={b.id}>{b.booking_number}</option>)}</select></label><label className="text-sm">Expires after minutes<input name="minutes" type="number" min="1" max="43200" defaultValue="10080" required/></label><button className="btn" disabled={pending}>{pending?'Creating…':'Create link'}</button>{state.error&&<p role="alert" className="text-red-700">{state.error}</p>}{state.url&&<div role="status"><p className="text-sm font-semibold">Copy this link now. It is shown only once.</p><input readOnly aria-label="One-time tracking link" value={state.url}/></div>}</form>;
}
