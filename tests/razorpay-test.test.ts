import { createHmac } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { razorpayTestModeEnabled, verifyRazorpaySignature, parseRazorpayTestEvent, applyMockBillingEvent, createRazorpayTestSubscription } from '../src/lib/razorpay-test';

describe('disabled Razorpay test adapter', () => {
  it('requires explicit test flag and test-mode credentials', () => {
    expect(razorpayTestModeEnabled({})).toBe(false);
    expect(razorpayTestModeEnabled({ RAZORPAY_TEST_MODE_ENABLED: 'true', RAZORPAY_KEY_ID: 'rzp_live_fake', RAZORPAY_KEY_SECRET: 'x', RAZORPAY_WEBHOOK_SECRET: 's' })).toBe(false);
    expect(razorpayTestModeEnabled({ RAZORPAY_TEST_MODE_ENABLED: 'true', RAZORPAY_KEY_ID: 'rzp_test_fake', RAZORPAY_KEY_SECRET: 'x', RAZORPAY_WEBHOOK_SECRET: 's' })).toBe(true);
  });
  it('checks HMAC over raw bytes and rejects malformed signatures', () => {
    const raw = '{"event":"subscription.activated"}';
    const signature = createHmac('sha256', 'test-secret').update(raw).digest('hex');
    expect(verifyRazorpaySignature(raw, signature, 'test-secret')).toBe(true);
    expect(verifyRazorpaySignature(`${raw} `, signature, 'test-secret')).toBe(false);
    expect(verifyRazorpaySignature(raw, 'bad', 'test-secret')).toBe(false);
  });
  it('accepts only recognized subscription events with an event id', () => {
    const raw = JSON.stringify({ event: 'subscription.activated', created_at: 1760000000, payload: { subscription: { entity: { id: 'sub_12345678' } } } });
    expect(parseRazorpayTestEvent(raw, 'evt_12345678')?.subscriptionId).toBe('sub_12345678');
    expect(parseRazorpayTestEvent(raw, null)).toBeNull();
    expect(parseRazorpayTestEvent(raw.replace('subscription.activated', 'unknown.event'), 'evt_12345678')).toBeNull();
  });
  it('deduplicates mocked payments and ignores stale lifecycle events', () => {
    const initial = { subscriptionId: 'sub_12345678', status: 'trialing' as const, capturedPaise: 0, refundedPaise: 0, lastLifecycleAt: 0, processedIds: new Set<string>() };
    const activated = applyMockBillingEvent(initial, { id: 'evt_activated', event: 'subscription.activated', subscriptionId: initial.subscriptionId, createdAt: 200 });
    const capturedEvent = { id: 'evt_captured', event: 'payment.captured' as const, subscriptionId: initial.subscriptionId, createdAt: 201, amountPaise: 99900 };
    const paid = applyMockBillingEvent(activated, capturedEvent);
    expect(paid.status).toBe('active');
    expect(applyMockBillingEvent(paid, capturedEvent).capturedPaise).toBe(99900);
    const stale = applyMockBillingEvent(paid, { id: 'evt_stale', event: 'subscription.halted', subscriptionId: initial.subscriptionId, createdAt: 100 });
    expect(stale.status).toBe('active');
    const halted = applyMockBillingEvent(stale, { id: 'evt_halted', event: 'subscription.halted', subscriptionId: initial.subscriptionId, createdAt: 202 });
    expect(halted.status).toBe('past_due');
    expect(() => applyMockBillingEvent(halted, { id: 'evt_bad_refund', event: 'payment.refunded', subscriptionId: initial.subscriptionId, createdAt: 203, amountPaise: 99901 })).toThrow();
  });
  it('rejects untrusted payment currency and amount', () => {
    const payload = { event: 'payment.captured', created_at: 1760000000, payload: { payment: { entity: { subscription_id: 'sub_12345678', currency: 'USD', amount: 99900 } } } };
    expect(parseRazorpayTestEvent(JSON.stringify(payload), 'evt_12345678')).toBeNull();
    payload.payload.payment.entity.currency = 'INR';
    expect(parseRazorpayTestEvent(JSON.stringify(payload), 'evt_12345678')?.amountPaise).toBe(99900);
  });
  it('prepares test-only subscription requests without calling a provider when disabled', async () => {
    const env = { RAZORPAY_TEST_MODE_ENABLED: 'true', RAZORPAY_KEY_ID: 'rzp_test_fake', RAZORPAY_KEY_SECRET: 'fake-secret', RAZORPAY_WEBHOOK_SECRET: 'fake-webhook' };
    let called = 0;
    const send = (async (url: string | URL | Request, init?: RequestInit) => {
      called++;
      expect(String(url)).toBe('https://api.razorpay.com/v1/subscriptions');
      expect(JSON.parse(String(init?.body)).total_count).toBe(12);
      return new Response(JSON.stringify({ id: 'sub_12345678' }), { status: 200 });
    }) as typeof fetch;
    await expect(createRazorpayTestSubscription('plan_12345678', '00000000-0000-4000-8000-000000000001', {}, send)).rejects.toThrow('disabled');
    expect(called).toBe(0);
    await expect(createRazorpayTestSubscription('plan_12345678', '00000000-0000-4000-8000-000000000001', env, send)).resolves.toBe('sub_12345678');
    expect(called).toBe(1);
  });
});
