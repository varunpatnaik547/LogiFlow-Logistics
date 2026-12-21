import { requireUser } from '@/lib/auth';
import { razorpayRequest, razorpaySecretsReady } from '@/lib/razorpay-billing';
import { supabaseService } from '@/lib/supabase/service';

const headers = { 'Cache-Control': 'no-store' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(request: Request) {
  if (process.env.RAZORPAY_CHECKOUT_ENABLED !== 'true' || !razorpaySecretsReady()) return Response.json({ error: 'Test billing is disabled' }, { status: 503, headers });
  const { supabase } = await requireUser();
  const { data: admin } = await supabase.rpc('is_platform_admin');
  if (!admin) return Response.json({ error: 'Platform administrator required' }, { status: 403, headers });
  let body: { paymentId?: string; amountPaise?: number; requestKey?: string };
  try { body = await request.json(); } catch { return Response.json({ error: 'Invalid request' }, { status: 400, headers }); }
  const paymentId = body.paymentId ?? '', amount = body.amountPaise, requestKey = body.requestKey ?? '';
  if (!/^pay_[A-Za-z0-9]{6,64}$/.test(paymentId) || !Number.isSafeInteger(amount) || !amount || amount <= 0 || !uuid.test(requestKey)) return Response.json({ error: 'Invalid refund request' }, { status: 400, headers });
  const begun = await supabase.rpc('platform_begin_refund', { p_payment_id: paymentId, p_amount_paise: amount, p_key: requestKey });
  if (begun.error) return Response.json({ error: 'Refund exceeds available payment or is unauthorized' }, { status: 409, headers });
  const details = await supabase.rpc('platform_refund_request_details', { p_id: begun.data });
  const saved = details.data?.[0];
  if (!saved || saved.provider_payment_id !== paymentId || saved.amount_paise !== amount) return Response.json({ error: 'Refund request unavailable' }, { status: 503, headers });
  if (saved.provider_refund_id) return Response.json({ status: saved.status, refundId: saved.provider_refund_id }, { headers });
  try {
    const provider = await razorpayRequest(`/payments/${paymentId}/refund`, { method: 'POST', body: { amount }, refundIdempotencyKey: requestKey });
    if (typeof provider.id !== 'string' || !/^rfnd_[A-Za-z0-9]{6,64}$/.test(provider.id) || provider.payment_id !== paymentId || provider.amount !== amount || provider.currency !== 'INR') return Response.json({ error: 'Provider refund mismatch' }, { status: 503, headers });
    const bound = await supabaseService().rpc('bind_razorpay_refund', { p_request: begun.data, p_refund: provider.id });
    if (bound.error) return Response.json({ error: 'Refund needs reconciliation' }, { status: 503, headers });
    return Response.json({ status: 'pending_webhook', refundId: provider.id }, { status: 202, headers });
  } catch { return Response.json({ error: 'Refund request is pending; retry with the same request key' }, { status: 503, headers }); }
}
