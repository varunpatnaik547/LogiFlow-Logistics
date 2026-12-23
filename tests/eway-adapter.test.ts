import { afterEach, describe, expect, it } from 'vitest';
import { ewayBillAdapter, validateSyntheticEwayRequest } from '../src/lib/eway/adapter';

const now = Date.parse('2026-12-23T12:00:00Z');
const fixture = {
  organizationId: '16900b9e-2c06-4d08-9fae-a16ba82d0d84',
  bookingId: 'ef7b8d3c-417b-4365-81d5-4462609ab774',
  lrId: 'bb3d311e-6f38-4e0d-9a57-5514b97a9733',
  tripId: '5bb9f709-63a9-4b41-b8e3-4f3343ae2310',
  requestKey: '9f35b7b8-d756-4f05-a486-574d43d6e830',
  documentNumber: 'TEST/2026/001', documentDate: '2026-12-23',
  vehicleNumber: 'CG04AB1234', distanceKm: 120,
};
afterEach(() => { delete process.env.EWAY_BILL_ENABLED; });

describe('disabled e-way bill adapter', () => {
  it('never generates, cancels or extends externally', async () => {
    const adapter = ewayBillAdapter();
    expect(adapter.enabled).toBe(false);
    expect(await adapter.generate(fixture)).toEqual({ status: 'disabled' });
    expect(await adapter.cancel(fixture.lrId)).toEqual({ status: 'disabled' });
    expect(await adapter.extend(fixture.lrId, '2026-12-24T12:00:00Z')).toEqual({ status: 'disabled' });
  });
  it('refuses enablement without an approved provider', () => {
    process.env.EWAY_BILL_ENABLED = 'true';
    expect(() => ewayBillAdapter()).toThrow(/No e-way bill provider/);
  });
  it('validates synthetic document and transport data', () => {
    expect(validateSyntheticEwayRequest(fixture, now).valid).toBe(true);
    expect(validateSyntheticEwayRequest({ ...fixture, documentNumber: 'bad number' }, now).valid).toBe(false);
    expect(validateSyntheticEwayRequest({ ...fixture, vehicleNumber: 'X' }, now).valid).toBe(false);
    expect(validateSyntheticEwayRequest({ ...fixture, distanceKm: -1 }, now).valid).toBe(false);
    expect(validateSyntheticEwayRequest({ ...fixture, documentDate: '2026-11-01' }, now).valid).toBe(false);
    expect(validateSyntheticEwayRequest({ ...fixture, gstin: 'synthetic' }, now).valid).toBe(false);
  });
});
