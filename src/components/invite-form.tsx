'use client';

import { useActionState } from 'react';
import { inviteMember, type InviteState } from '@/app/actions';

const initialState: InviteState = { error: null, url: null };

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteMember, initialState);
  return <form action={action} className="card p-6 h-fit">
    <h2 className="font-semibold mb-4">Invite employee</h2>
    <label className="text-sm">Email<input name="email" type="email" required className="mt-2 mb-4"/></label>
    <label className="text-sm">Role<select name="role" className="mt-2 mb-4"><option value="operations_manager">Operations manager</option><option value="booking_executive">Booking executive</option><option value="accountant">Accountant</option><option value="driver">Driver</option><option value="customer">Customer</option></select></label>
    <button className="btn w-full" disabled={pending}>{pending ? 'Creating…' : 'Create invitation'}</button>
    {state.error && <p role="alert" className="text-red-700 text-sm mt-3">{state.error}</p>}
    {state.url && <div className="mt-4"><p className="font-semibold text-sm">Invitation link created</p><p className="text-xs text-slate-500 my-2">Copy and share securely. This link expires in seven days and is shown only once.</p><input readOnly aria-label="Invitation link" value={state.url}/></div>}
    <p className="text-xs text-slate-500 mt-3">Share the invitation link through your approved channel. Automated email delivery is not configured.</p>
  </form>;
}
