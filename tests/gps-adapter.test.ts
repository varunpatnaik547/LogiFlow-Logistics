import { afterEach, describe, expect, it } from 'vitest';
import { gpsAdapter, validateGpsEvent } from '../src/lib/gps/adapter';

const now = Date.parse('2026-12-23T12:00:00Z');
const event = {
  organizationId: '16900b9e-2c06-4d08-9fae-a16ba82d0d84',
  deviceId: 'ef7b8d3c-417b-4365-81d5-4462609ab774',
  eventKey: 'bb3d311e-6f38-4e0d-9a57-5514b97a9733',
  latitude: 21.2514,
  longitude: 81.6296,
  observedAt: '2026-12-23T11:59:00Z',
};

afterEach(() => { delete process.env.GPS_INGESTION_ENABLED; });

describe('disabled GPS adapter', () => {
  it('stays disabled and makes no ingestion call', async () => {
    const adapter = gpsAdapter();
    expect(adapter.enabled).toBe(false);
    expect(await adapter.ingest(event)).toEqual({ status: 'disabled' });
  });
  it('refuses an enablement flag without an approved provider', () => {
    process.env.GPS_INGESTION_ENABLED = 'true';
    expect(() => gpsAdapter()).toThrow(/No GPS provider/);
  });
  it('validates coordinates and observation age', () => {
    expect(validateGpsEvent(event, now).valid).toBe(true);
    expect(validateGpsEvent({ ...event, latitude: 91 }, now).valid).toBe(false);
    expect(validateGpsEvent({ ...event, longitude: -181 }, now).valid).toBe(false);
    expect(validateGpsEvent({ ...event, observedAt: '2026-12-22T11:59:00Z' }, now)).toMatchObject({ valid: false, reason: 'invalid_timestamp' });
    expect(validateGpsEvent({ ...event, observedAt: '2026-12-23T12:06:00Z' }, now)).toMatchObject({ valid: false, reason: 'invalid_timestamp' });
  });
});
