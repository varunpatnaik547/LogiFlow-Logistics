import { z } from 'zod';

export const gpsEventSchema = z.object({
  organizationId: z.uuid(),
  deviceId: z.uuid(),
  eventKey: z.uuid(),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  observedAt: z.iso.datetime({ offset: true }),
}).strict();

export type GpsEvent = z.infer<typeof gpsEventSchema>;
export type GpsAdapterResult = { status: 'disabled' };

export interface GpsAdapter {
  readonly enabled: boolean;
  ingest(event: GpsEvent): Promise<GpsAdapterResult>;
}

class DisabledGpsAdapter implements GpsAdapter {
  readonly enabled = false;
  async ingest(event: GpsEvent): Promise<GpsAdapterResult> {
    void event;
    return { status: 'disabled' };
  }
}

export function gpsAdapter(): GpsAdapter {
  if (process.env.GPS_INGESTION_ENABLED === 'true') {
    throw new Error('No GPS provider is approved or configured');
  }
  return new DisabledGpsAdapter();
}

export function validateGpsEvent(input: unknown, now = Date.now()) {
  const parsed = gpsEventSchema.safeParse(input);
  if (!parsed.success) return { valid: false as const, reason: 'invalid_payload' as const };
  const observed = Date.parse(parsed.data.observedAt);
  if (observed > now + 5 * 60_000 || observed < now - 24 * 60 * 60_000) {
    return { valid: false as const, reason: 'invalid_timestamp' as const };
  }
  return { valid: true as const, event: parsed.data };
}
