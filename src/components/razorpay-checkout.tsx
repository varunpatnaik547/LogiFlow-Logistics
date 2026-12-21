'use client';

import { useState } from 'react';

type RazorpayResponse = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
type RazorpayWindow = Window & { Razorpay?: new (options: Record<string, unknown>) => { open: () => void } };

async function loadCheckoutScript(): Promise<boolean> {
  const view = window as RazorpayWindow;
  if (view.Razorpay) return true;
  return new Promise(resolve => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(view.Razorpay));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

export function RazorpayCheckout({ plans, canCancel }: { plans: { code: string; name: string }[]; canCancel: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function start(plan: string) {
    if (busy) return;
    setBusy(true); setMessage('Preparing secure test checkout…');
    try {
      const response = await fetch('/api/billing/razorpay/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan, requestKey: crypto.randomUUID() }) });
      if (!response.ok) throw Error('Checkout could not be prepared. No payment was made.');
      const checkout = await response.json() as { subscriptionId: string; keyId: string };
      if (!(await loadCheckoutScript())) throw Error('Payment window is unavailable.');
      const gateway = (window as RazorpayWindow).Razorpay!;
      new gateway({ key: checkout.keyId, subscription_id: checkout.subscriptionId, name: 'LogiFlow Test', description: `${plan} monthly subscription (sandbox)`, handler: async (result: RazorpayResponse) => {
        const verified = await fetch('/api/billing/razorpay/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentId: result.razorpay_payment_id, subscriptionId: result.razorpay_subscription_id, signature: result.razorpay_signature }) });
        setMessage(verified.ok ? 'Test payment verified. Subscription access updates after the signed webhook is recorded.' : 'Payment verification is pending. Check the test billing history before retrying.');
      } }).open();
      setMessage('Complete the test checkout in the Razorpay window.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Checkout is unavailable.'); }
    finally { setBusy(false); }
  }
  async function cancel() {
    if (busy) return;
    setBusy(true); setMessage('Requesting cancellation at period end…');
    try {
      const response = await fetch('/api/billing/razorpay/cancel', { method: 'POST' });
      setMessage(response.ok ? 'Cancellation is scheduled for the end of the current period.' : 'Cancellation could not be confirmed. Please check again before retrying.');
    } catch { setMessage('Cancellation could not be confirmed.'); }
    finally { setBusy(false); }
  }
  return <section className="card p-5 space-y-3"><h2 className="text-xl font-semibold">Razorpay test checkout</h2><p className="text-sm text-slate-600">Sandbox only. No live payment keys are accepted.</p><div className="flex flex-wrap gap-3">{plans.map(plan => <button key={plan.code} disabled={busy} onClick={() => start(plan.code)} className="rounded bg-teal-700 px-4 py-2 text-white disabled:opacity-50">Choose {plan.name}</button>)}{canCancel && <button disabled={busy} onClick={cancel} className="rounded border border-slate-400 px-4 py-2 disabled:opacity-50">Cancel at period end</button>}</div>{message && <p role="status" className="text-sm">{message}</p>}</section>;
}
