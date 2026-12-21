import { createHash } from 'node:crypto';
import { verifyRazorpaySignature } from '@/lib/razorpay-test';
import { parseBillingWebhook, razorpaySecretsReady } from '@/lib/razorpay-billing';
import { supabaseService } from '@/lib/supabase/service';

export async function POST(request: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  if (!razorpaySecretsReady()) return Response.json({ error: 'Test billing is disabled' }, { status: 503, headers });
  if (Number(request.headers.get('content-length') ?? 0) > 128_000) return Response.json({ error: 'Payload too large' }, { status: 413, headers });
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > 128_000) return Response.json({ error: 'Payload too large' }, { status: 413, headers });
  if (!verifyRazorpaySignature(raw, request.headers.get('x-razorpay-signature'), process.env.RAZORPAY_WEBHOOK_SECRET!)) return Response.json({ error: 'Invalid signature' }, { status: 401, headers });
  const event = parseBillingWebhook(raw.toString('utf8'), request.headers.get('x-razorpay-event-id'));
  if (!event) return Response.json({ error: 'Invalid or unsupported event' }, { status: 422, headers });
  const rpc = event.kind === 'refund.failed' ? 'reconcile_razorpay_failed_refund' : 'reconcile_razorpay_webhook';
  const args = event.kind === 'refund.failed' ? {
    p_event_id: event.eventId,
    p_payload_sha256: createHash('sha256').update(raw).digest('hex'),
    p_payment_id: event.paymentId,
    p_refund_id: event.refundId,
    p_amount_paise: event.amountPaise,
    p_currency: event.currency,
    p_occurred_at: event.occurredAt,
  } : {
    p_event_id: event.eventId,
    p_payload_sha256: createHash('sha256').update(raw).digest('hex'),
    p_event_type: event.kind,
    p_subscription_id: event.subscriptionId,
    p_plan_id: event.planId,
    p_payment_id: event.paymentId,
    p_refund_id: event.refundId,
    p_amount_paise: event.amountPaise,
    p_currency: event.currency,
    p_period_start: event.periodStart,
    p_period_end: event.periodEnd,
    p_occurred_at: event.occurredAt,
  };
  const { data, error } = await supabaseService().rpc(rpc, args);
  if (error) return Response.json({ error: 'Reconciliation pending retry' }, { status: 503, headers });
  return Response.json({ status: data }, { headers });
}
