import { razorpayTestModeEnabled, verifyRazorpaySignature, parseRazorpayTestEvent } from '@/lib/razorpay-test';

export async function POST(request: Request) {
  if (!razorpayTestModeEnabled()) return Response.json({ error: 'Test billing is disabled' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const raw = await request.text();
  if (raw.length > 128_000) return Response.json({ error: 'Payload too large' }, { status: 413 });
  if (!verifyRazorpaySignature(raw, request.headers.get('x-razorpay-signature'), process.env.RAZORPAY_WEBHOOK_SECRET!)) return Response.json({ error: 'Invalid signature' }, { status: 401 });
  const event = parseRazorpayTestEvent(raw, request.headers.get('x-razorpay-event-id'));
  if (!event) return Response.json({ error: 'Unsupported event' }, { status: 422 });
  // Durable, idempotent payment reconciliation requires a verified sandbox
  // subscription and an audited database writer. Return non-2xx so Razorpay
  // retries rather than silently treating an unrecorded charge as processed.
  return Response.json({ error: 'Sandbox reconciliation is not configured' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}
