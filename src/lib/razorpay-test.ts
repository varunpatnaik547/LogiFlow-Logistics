import { createHmac, timingSafeEqual } from 'node:crypto';

export type RazorpayTestEvent = {
  id: string;
  event: 'subscription.activated' | 'subscription.halted' | 'subscription.cancelled' | 'payment.captured' | 'payment.refunded';
  subscriptionId: string;
  createdAt: number;
  amountPaise?: number;
};

export function razorpayTestModeEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env.RAZORPAY_TEST_MODE_ENABLED === 'true'
    && !!env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')
    && !!env.RAZORPAY_KEY_SECRET
    && !!env.RAZORPAY_WEBHOOK_SECRET;
}

export async function createRazorpayTestSubscription(
  planId: string,
  organizationId: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  send: typeof fetch = fetch,
): Promise<string> {
  if (!razorpayTestModeEnabled(env)) throw Error('Razorpay test mode is disabled');
  if (!/^plan_[A-Za-z0-9]{6,64}$/.test(planId) || !/^[0-9a-f-]{36}$/i.test(organizationId)) throw Error('Invalid subscription request');
  const authorization = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const response = await send('https://api.razorpay.com/v1/subscriptions', {
    method: 'POST',
    headers: { Authorization: `Basic ${authorization}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan_id: planId, total_count: 12, notes: { organization_id: organizationId } }),
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  });
  if (!response.ok) throw Error('Razorpay test subscription creation failed');
  const value: unknown = await response.json();
  const id = (value as Record<string, unknown>)?.id;
  if (typeof id !== 'string' || !/^sub_[A-Za-z0-9]{6,64}$/.test(id)) throw Error('Invalid Razorpay response');
  return id;
}

export function verifyRazorpaySignature(rawBody: string | Buffer, signature: string | null, secret: string): boolean {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature) || !secret) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const supplied = Buffer.from(signature, 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function parseRazorpayTestEvent(rawBody: string, eventId: string | null): RazorpayTestEvent | null {
  if (!eventId || !/^[A-Za-z0-9_-]{8,128}$/.test(eventId)) return null;
  let payload: unknown;
  try { payload = JSON.parse(rawBody); } catch { return null; }
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  const event = record.event;
  if (event !== 'subscription.activated' && event !== 'subscription.halted' && event !== 'subscription.cancelled' && event !== 'payment.captured' && event !== 'payment.refunded') return null;
  const contents = record.payload as Record<string, unknown> | undefined;
  const subscription = (contents?.subscription as Record<string, unknown> | undefined)?.entity as Record<string, unknown> | undefined;
  const payment = (contents?.payment as Record<string, unknown> | undefined)?.entity as Record<string, unknown> | undefined;
  const isPayment = event === 'payment.captured' || event === 'payment.refunded';
  const subscriptionId = isPayment ? payment?.subscription_id : subscription?.id;
  const createdAt = record.created_at;
  if (typeof subscriptionId !== 'string' || !/^sub_[A-Za-z0-9]{6,64}$/.test(subscriptionId) || typeof createdAt !== 'number' || !Number.isSafeInteger(createdAt) || createdAt <= 0) return null;
  const amountPaise = payment?.amount;
  if (isPayment && (payment?.currency !== 'INR' || typeof amountPaise !== 'number' || !Number.isSafeInteger(amountPaise) || amountPaise <= 0)) return null;
  return { id: eventId, event, subscriptionId, createdAt, ...(isPayment ? { amountPaise: amountPaise as number } : {}) };
}

export type MockBillingState = {
  subscriptionId: string;
  status: 'trialing' | 'active' | 'past_due' | 'canceled';
  capturedPaise: number;
  refundedPaise: number;
  lastLifecycleAt: number;
  processedIds: ReadonlySet<string>;
};

export function applyMockBillingEvent(state: MockBillingState, event: RazorpayTestEvent): MockBillingState {
  if (event.subscriptionId !== state.subscriptionId) throw Error('Subscription mismatch');
  if (state.processedIds.has(event.id)) return state;
  const processedIds = new Set(state.processedIds).add(event.id);
  if (event.event === 'payment.captured') return { ...state, processedIds, capturedPaise: state.capturedPaise + event.amountPaise! };
  if (event.event === 'payment.refunded') {
    if (state.refundedPaise + event.amountPaise! > state.capturedPaise) throw Error('Refund exceeds captured amount');
    return { ...state, processedIds, refundedPaise: state.refundedPaise + event.amountPaise! };
  }
  if (event.createdAt < state.lastLifecycleAt) return { ...state, processedIds };
  const status = event.event === 'subscription.activated' ? 'active' : event.event === 'subscription.halted' ? 'past_due' : 'canceled';
  return { ...state, processedIds, status, lastLifecycleAt: event.createdAt };
}
