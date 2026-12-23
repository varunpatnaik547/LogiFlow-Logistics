import { z } from 'zod';

export const externalChannelSchema = z.enum(['email', 'sms', 'whatsapp', 'push']);
export type ExternalChannel = z.infer<typeof externalChannelSchema>;

export const externalDeliverySchema = z.object({
  organizationId: z.uuid(),
  recipientUserId: z.uuid(),
  templateId: z.uuid(),
  idempotencyKey: z.uuid(),
}).strict();
export type ExternalDelivery = z.infer<typeof externalDeliverySchema>;
export type ExternalDeliveryResult = { status: 'disabled' | 'mock_delivered' | 'mock_failed' };

export interface ExternalNotificationAdapter {
  readonly channel: ExternalChannel;
  readonly enabled: boolean;
  deliver(delivery: ExternalDelivery): Promise<ExternalDeliveryResult>;
}

class DisabledExternalAdapter implements ExternalNotificationAdapter {
  readonly enabled = false;
  constructor(readonly channel: ExternalChannel) {}
  async deliver(delivery: ExternalDelivery): Promise<ExternalDeliveryResult> {
    void delivery;
    return { status: 'disabled' };
  }
}

export function externalNotificationAdapter(channel: ExternalChannel): ExternalNotificationAdapter {
  if (process.env.EXTERNAL_NOTIFICATIONS_ENABLED === 'true') {
    throw new Error('No external notification provider is approved or configured');
  }
  return new DisabledExternalAdapter(channel);
}
