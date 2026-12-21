'use client';

import { useState } from 'react';

export function RazorpayRefundForm({ paymentId, availablePaise }: { paymentId: string; availablePaise: number }) {
  const [amount, setAmount] = useState(availablePaise);
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit() {
    if (busy || !Number.isSafeInteger(amount) || amount < 1 || amount > availablePaise) return;
    setBusy(true); setMessage('Requesting test refund…');
    try {
      const response = await fetch('/api/platform/refunds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentId, amountPaise: amount, requestKey }) });
      if (!response.ok) { setMessage('Refund is not confirmed. Retry with the same amount and request key.'); return; }
      setMessage('Test refund requested. The ledger updates after the signed processed webhook.');
      setRequestKey(crypto.randomUUID());
    } catch { setMessage('Refund is not confirmed. Retry without changing the amount.'); }
    finally { setBusy(false); }
  }
  return <div className="flex flex-wrap items-center gap-2"><label className="text-sm">Refund paise <input type="number" min="1" max={availablePaise} value={amount} onChange={event => setAmount(Number(event.target.value))} className="w-28"/></label><button disabled={busy || availablePaise < 1} onClick={submit} className="text-teal-700 disabled:opacity-50">Request test refund</button>{message && <span role="status" className="text-sm">{message}</span>}</div>;
}
