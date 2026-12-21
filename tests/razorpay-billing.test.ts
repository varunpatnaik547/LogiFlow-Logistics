import { createHmac } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { parseBillingWebhook, verifyCheckoutSignature, razorpaySecretsReady, providerPlanId, razorpayRequest } from '../src/lib/razorpay-billing';

const subscription = { id: 'sub_12345678', plan_id: 'plan_12345678', current_start: 1760000000, current_end: 1762600000 };
const payment = { id: 'pay_12345678', amount: 99900, currency: 'INR', status: 'captured' };
const charged = JSON.stringify({ event: 'subscription.charged', created_at: 1760000010, payload: { subscription: { entity: subscription }, payment: { entity: payment } } });

describe('Razorpay sandbox billing adapter', () => {
  it('parses narrow subscription charges without customer contact data', () => {
    const value = parseBillingWebhook(charged, 'evt_12345678');
    expect(value).toMatchObject({ kind: 'subscription.charged', subscriptionId: subscription.id, planId: subscription.plan_id, paymentId: payment.id, amountPaise: 99900, currency: 'INR' });
    expect(JSON.stringify(value)).not.toContain('customer');
    expect(parseBillingWebhook(charged, null)).toBeNull();
  });
  it('rejects malformed capture, plan and period fields', () => {
    expect(parseBillingWebhook(charged.replace('captured', 'authorized'), 'evt_12345678')).toBeNull();
    expect(parseBillingWebhook(charged.replace('plan_12345678', 'plan_bad'), 'evt_12345678')).toBeNull();
    expect(parseBillingWebhook(charged.replace('1762600000', '1750000000'), 'evt_12345678')).toBeNull();
  });
  it('parses processed refunds with payment linkage', () => {
    const refund = JSON.stringify({ event: 'refund.processed', created_at: 1760000030, payload: { refund: { entity: { id: 'rfnd_12345678', payment_id: payment.id, amount: 25000, currency: 'INR', status: 'processed' } } } });
    expect(parseBillingWebhook(refund, 'evt_refund123')).toMatchObject({ kind: 'refund.processed', paymentId: payment.id, refundId: 'rfnd_12345678', amountPaise: 25000 });
    expect(parseBillingWebhook(refund.replace('processed', 'failed'), 'evt_refund123')).toBeNull();
    const failed = refund.replaceAll('processed', 'failed');
    expect(parseBillingWebhook(failed, 'evt_failed123')).toMatchObject({ kind: 'refund.failed', refundId: 'rfnd_12345678' });
  });
  it('verifies checkout callback HMAC without granting entitlement', () => {
    const signature = createHmac('sha256', 'test-secret').update(`${payment.id}|${subscription.id}`).digest('hex');
    expect(verifyCheckoutSignature(payment.id, subscription.id, signature, 'test-secret')).toBe(true);
    expect(verifyCheckoutSignature(payment.id, 'sub_87654321', signature, 'test-secret')).toBe(false);
  });
  it('requires all test-only server secrets and provider IDs', () => {
    const env = { ...process.env, RAZORPAY_TEST_MODE_ENABLED: 'true', RAZORPAY_KEY_ID: 'rzp_test_fake', RAZORPAY_KEY_SECRET: 'fake', RAZORPAY_WEBHOOK_SECRET: 'fake', SUPABASE_SERVICE_ROLE_KEY: 'fake', RAZORPAY_STARTER_PLAN_ID: 'plan_12345678' };
    expect(razorpaySecretsReady(env)).toBe(true);
    expect(providerPlanId('starter', env)).toBe('plan_12345678');
    expect(providerPlanId('growth', env)).toBeNull();
    expect(razorpaySecretsReady({ ...env, RAZORPAY_KEY_ID: 'rzp_live_fake' })).toBe(false);
  });
  it('sends only test API requests with mocked transport', async () => {
    const env = { ...process.env, RAZORPAY_TEST_MODE_ENABLED: 'true', RAZORPAY_KEY_ID: 'rzp_test_fake', RAZORPAY_KEY_SECRET: 'fake', RAZORPAY_WEBHOOK_SECRET: 'fake', SUPABASE_SERVICE_ROLE_KEY: 'fake' };
    let calls = 0;
    const send = (async (url: string | URL | Request, options?: RequestInit) => {
      calls++;
      expect(String(url)).toBe('https://api.razorpay.com/v1/subscriptions');
      expect(options?.method).toBe('POST');
      expect(JSON.parse(String(options?.body)).total_count).toBe(12);
      return new Response(JSON.stringify({ id: subscription.id, plan_id: subscription.plan_id }), { status: 200 });
    }) as typeof fetch;
    await expect(razorpayRequest('/subscriptions', { method: 'POST', body: { plan_id: subscription.plan_id, total_count: 12 } }, send, env)).resolves.toMatchObject({ id: subscription.id });
    expect(calls).toBe(1);
    await expect(razorpayRequest('/bad-path', {}, send, env)).rejects.toThrow('Invalid provider path');
    expect(calls).toBe(1);
  });
});
