import { z } from 'zod';

export const syntheticEwayRequestSchema = z.object({
  organizationId: z.uuid(), bookingId: z.uuid(), lrId: z.uuid(), tripId: z.uuid(),
  requestKey: z.uuid(),
  documentNumber: z.string().regex(/^[A-Za-z0-9/-]{3,40}$/),
  documentDate: z.iso.date(),
  vehicleNumber: z.string().regex(/^[A-Za-z0-9 -]{5,20}$/),
  distanceKm: z.number().finite().positive().max(5000),
}).strict();
export type SyntheticEwayRequest = z.infer<typeof syntheticEwayRequestSchema>;

export interface EwayBillAdapter {
  readonly enabled: boolean;
  generate(request: SyntheticEwayRequest): Promise<{ status: 'disabled' }>;
  cancel(recordId: string): Promise<{ status: 'disabled' }>;
  extend(recordId: string, validUntil: string): Promise<{ status: 'disabled' }>;
}

class DisabledEwayAdapter implements EwayBillAdapter {
  readonly enabled = false;
  async generate(request: SyntheticEwayRequest): Promise<{ status: 'disabled' }> { void request; return { status: 'disabled' }; }
  async cancel(recordId: string): Promise<{ status: 'disabled' }> { void recordId; return { status: 'disabled' }; }
  async extend(recordId: string, validUntil: string): Promise<{ status: 'disabled' }> { void recordId; void validUntil; return { status: 'disabled' }; }
}

export function ewayBillAdapter(): EwayBillAdapter {
  if (process.env.EWAY_BILL_ENABLED === 'true') throw new Error('No e-way bill provider is approved or configured');
  return new DisabledEwayAdapter();
}

export function validateSyntheticEwayRequest(input: unknown, now = Date.now()) {
  const parsed = syntheticEwayRequestSchema.safeParse(input);
  if (!parsed.success) return { valid: false as const, reason: 'invalid_document_or_transport' as const };
  const day = Date.parse(`${parsed.data.documentDate}T00:00:00Z`);
  if (day < now - 31 * 86_400_000 || day > now + 2 * 86_400_000) {
    return { valid: false as const, reason: 'invalid_document_date' as const };
  }
  return { valid: true as const, request: parsed.data };
}
