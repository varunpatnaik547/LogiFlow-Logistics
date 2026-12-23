import { afterEach, describe, expect, it } from 'vitest';
import { externalDeliverySchema, externalNotificationAdapter, type ExternalChannel, type ExternalNotificationAdapter, type ExternalDeliveryResult } from '../src/lib/notifications/external-adapters';

const fixture = {
  organizationId: '16900b9e-2c06-4d08-9fae-a16ba82d0d84',
  recipientUserId: 'ae5307b2-285c-4cd3-ac7b-f6ec05eef372',
  templateId: 'ef7b8d3c-417b-4365-81d5-4462609ab774',
  idempotencyKey: 'bb3d311e-6f38-4e0d-9a57-5514b97a9733',
};

afterEach(() => { delete process.env.EXTERNAL_NOTIFICATIONS_ENABLED; });

describe('disabled external notification adapters', () => {
  it.each(['email', 'sms', 'whatsapp', 'push'] as ExternalChannel[])('%s never sends', async channel => {
    const adapter = externalNotificationAdapter(channel);
    expect(adapter.enabled).toBe(false);
    expect(await adapter.deliver(fixture)).toEqual({ status: 'disabled' });
  });
  it('rejects contact details in the queue contract', () => {
    expect(externalDeliverySchema.safeParse({ ...fixture, email: 'synthetic@example.invalid' }).success).toBe(false);
    expect(externalDeliverySchema.safeParse({ ...fixture, phone: '+911234567890' }).success).toBe(false);
  });
  it('refuses accidental enablement without an approved provider', () => {
    process.env.EXTERNAL_NOTIFICATIONS_ENABLED = 'true';
    expect(() => externalNotificationAdapter('email')).toThrow(/No external notification provider/);
  });
  it('uses a test-only mock without network access', async () => {
    class MockAdapter implements ExternalNotificationAdapter {
      readonly channel = 'email';
      readonly enabled = true;
      attempts = 0;
      async deliver(): Promise<ExternalDeliveryResult> { this.attempts++; return { status: this.attempts === 1 ? 'mock_failed' : 'mock_delivered' }; }
    }
    const mock = new MockAdapter();
    expect(await mock.deliver()).toEqual({ status: 'mock_failed' });
    expect(await mock.deliver()).toEqual({ status: 'mock_delivered' });
    expect(mock.attempts).toBe(2);
  });
});
