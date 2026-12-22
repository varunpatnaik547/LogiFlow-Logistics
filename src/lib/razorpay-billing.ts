import { createHmac, timingSafeEqual } from 'node:crypto';

const providerId = /^(?:plan|sub|pay|rfnd)_[A-Za-z0-9]{6,64}$/;
const eventIdPattern = /^[A-Za-z0-9_-]{8,128}$/;
type Json = Record<string, unknown>;

export type BillingWebhook = {
  eventId: string;
  kind: 'subscription.activated' | 'subscription.charged' | 'subscription.halted' | 'subscription.paused' | 'subscription.cancelled' | 'subscription.completed' | 'refund.processed' | 'refund.failed';
  subscriptionId: string | null;
  planId: string | null;
  paymentId: string | null;
  refundId: string | null;
  amountPaise: number | null;
  currency: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  occurredAt: string;
};

function object(value: unknown): Json | null { return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : null; }
function unixDate(value: unknown): string | null { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < 4102444800 ? new Date(value * 1000).toISOString() : null; }
function validId(value: unknown, prefix: string): value is string { return typeof value === 'string' && providerId.test(value) && value.startsWith(`${prefix}_`); }

export function parseBillingWebhook(raw: string, eventId: string | null): BillingWebhook | null {
  if (!eventId || !eventIdPattern.test(eventId)) return null;
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return null; }
  const root = object(json), payload = object(root?.payload);
  const kind = root?.event;
  if (!root || !payload || !['subscription.activated', 'subscription.charged', 'subscription.halted', 'subscription.paused', 'subscription.cancelled', 'subscription.completed', 'refund.processed', 'refund.failed'].includes(String(kind))) return null;
  const occurredAt = unixDate(root.created_at);
  if (!occurredAt) return null;
  const sub = object(object(payload.subscription)?.entity);
  const payment = object(object(payload.payment)?.entity);
  const refund = object(object(payload.refund)?.entity);
  const isRefund = kind === 'refund.processed' || kind === 'refund.failed';
  const subscriptionId = isRefund ? null : sub?.id;
  const planId = isRefund ? null : sub?.plan_id;
  const paymentId = isRefund ? refund?.payment_id : payment?.id;
  const refundId = isRefund ? refund?.id : null;
  const amountPaise = isRefund ? refund?.amount : payment?.amount;
  const currency = isRefund ? refund?.currency : payment?.currency;
  if (isRefund) {
    if (!validId(paymentId, 'pay') || !validId(refundId, 'rfnd') || refund?.status !== (kind === 'refund.failed' ? 'failed' : 'processed')) return null;
  } else if (!validId(subscriptionId, 'sub') || !validId(planId, 'plan')) return null;
  if (kind === 'subscription.charged' && (!validId(paymentId, 'pay') || payment?.status !== 'captured')) return null;
  if ((kind === 'subscription.charged' || isRefund) && (currency !== 'INR' || typeof amountPaise !== 'number' || !Number.isSafeInteger(amountPaise) || amountPaise <= 0)) return null;
  const periodStart = unixDate(sub?.current_start), periodEnd = unixDate(sub?.current_end);
  if ((kind === 'subscription.activated' || kind === 'subscription.charged') && (!periodStart || !periodEnd || periodEnd <= periodStart)) return null;
  return {
    eventId, kind: kind as BillingWebhook['kind'],
    subscriptionId: typeof subscriptionId === 'string' ? subscriptionId : null,
    planId: typeof planId === 'string' ? planId : null,
    paymentId: typeof paymentId === 'string' ? paymentId : null,
    refundId: typeof refundId === 'string' ? refundId : null,
    amountPaise: typeof amountPaise === 'number' ? amountPaise : null,
    currency: typeof currency === 'string' ? currency : null,
    periodStart, periodEnd, occurredAt,
  };
}

export function verifyCheckoutSignature(paymentId: string, subscriptionId: string, signature: string | null, secret: string): boolean {
  if (!validId(paymentId, 'pay') || !validId(subscriptionId, 'sub') || !signature || !/^[0-9a-f]{64}$/i.test(signature) || !secret) return false;
  const expected = createHmac('sha256', secret).update(`${paymentId}|${subscriptionId}`).digest();
  const provided = Buffer.from(signature, 'hex');
  return provided.length === expected.length && timingSafeEqual(expected, provided);
}

export function razorpaySecretsReady(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.RAZORPAY_TEST_MODE_ENABLED === 'true'
    && !!env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')
    && !!env.RAZORPAY_KEY_SECRET
    && !!env.RAZORPAY_WEBHOOK_SECRET
    && !!env.SUPABASE_SERVICE_ROLE_KEY;
}

export function providerPlanId(code: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const key = { starter: 'RAZORPAY_STARTER_PLAN_ID', growth: 'RAZORPAY_GROWTH_PLAN_ID', pro: 'RAZORPAY_PRO_PLAN_ID' }[code as 'starter' | 'growth' | 'pro'];
  const value = key ? env[key] : null;
  return validId(value, 'plan') ? value : null;
}

export async function razorpayRequest(path: string, options: { method?: 'GET' | 'POST'; body?: Json; refundIdempotencyKey?: string } = {}, send: typeof fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<Json> {
  if (!razorpaySecretsReady(env)) throw Error('Razorpay test mode unavailable');
  if (!/^\/(?:plans|subscriptions|payments|invoices)(?:\/[A-Za-z0-9_]+){0,3}$/.test(path)) throw Error('Invalid provider path');
  if (options.refundIdempotencyKey && (!/^\/[A-Za-z0-9_]+\/pay_[A-Za-z0-9]+\/refund$/.test(path) || !/^[A-Za-z0-9_-]{10,128}$/.test(options.refundIdempotencyKey))) throw Error('Invalid refund idempotency request');
  const response = await send(`https://api.razorpay.com/v1${path}`, {
    method: options.method ?? 'GET',
    headers: { Authorization: `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64')}`, 'Content-Type': 'application/json', ...(options.refundIdempotencyKey ? { 'X-Refund-Idempotency': options.refundIdempotencyKey } : {}) },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(15000), cache: 'no-store',
  });
  if (!response.ok) throw Error(`Razorpay test API returned ${response.status}`);
  const value = object(await response.json());
  if (!value) throw Error('Invalid Razorpay response');
  return value;
}
