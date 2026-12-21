import { requireMembership } from '@/lib/auth';
import { razorpayRequest, razorpaySecretsReady, verifyCheckoutSignature } from '@/lib/razorpay-billing';

const headers = { 'Cache-Control': 'no-store' };
export async function POST(request: Request) {
  if (process.env.RAZORPAY_CHECKOUT_ENABLED !== 'true' || !razorpaySecretsReady()) return Response.json({ error: 'Test checkout is disabled' }, { status: 503, headers });
  const { supabase, organizationId, role } = await requireMembership('finance.read');
  if (role !== 'owner') return Response.json({ error: 'Owner required' }, { status: 403, headers });
  let body: { paymentId?: string; subscriptionId?: string; signature?: string };
  try { body = await request.json(); } catch { return Response.json({ error: 'Invalid request' }, { status: 400, headers }); }
  if (!verifyCheckoutSignature(body.paymentId ?? '', body.subscriptionId ?? '', body.signature ?? null, process.env.RAZORPAY_KEY_SECRET!)) return Response.json({ error: 'Invalid payment signature' }, { status: 401, headers });
  const { data: intent } = await supabase.from('billing_checkout_intents').select('provider_plan_id').eq('organization_id', organizationId).eq('provider_subscription_id', body.subscriptionId).single();
  if (!intent) return Response.json({ error: 'Payment is not linked to this organization' }, { status: 404, headers });
  try {
    const [payment, subscription] = await Promise.all([
      razorpayRequest(`/payments/${body.paymentId}`),
      razorpayRequest(`/subscriptions/${body.subscriptionId}`),
    ]);
    if (payment.id !== body.paymentId || payment.subscription_id !== body.subscriptionId || subscription.id !== body.subscriptionId || subscription.plan_id !== intent.provider_plan_id || payment.currency !== 'INR') return Response.json({ error: 'Provider payment mismatch' }, { status: 409, headers });
    if (payment.status !== 'captured') return Response.json({ status: 'awaiting_capture' }, { status: 202, headers });
    return Response.json({ status: 'verified_awaiting_webhook', providerStatus: subscription.status }, { headers });
  } catch { return Response.json({ error: 'Provider verification temporarily unavailable' }, { status: 503, headers }); }
}
