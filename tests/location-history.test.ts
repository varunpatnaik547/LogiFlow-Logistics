import { describe, expect, it } from 'vitest';
import { locationFreshness, locationPath } from '../src/lib/location-history';

describe('local trip locations', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  it('labels recent, delayed, stale, empty and future reports', () => {
    expect(locationFreshness('2026-12-22T11:50:00Z', now).state).toBe('recent');
    expect(locationFreshness('2026-12-22T11:30:00Z', now).state).toBe('delayed');
    expect(locationFreshness('2026-12-21T12:00:00Z', now).state).toBe('stale');
    expect(locationFreshness(null, now).state).toBe('empty');
    expect(locationFreshness('2026-12-22T12:02:00Z', now).state).toBe('unknown');
  });
  it('centers one point and connects two chronological coordinates', () => {
    const one = { latitude: 21, longitude: 81, recorded_at: '2026-12-22T12:00:00Z', accuracy_m: null, source: 'manual' };
    expect(locationPath([one]).markers).toEqual([{ x: 160, y: 90 }]);
    const two = { ...one, latitude: 22, longitude: 82 };
    const path = locationPath([two, one]);
    expect(path.markers).toHaveLength(2);
    expect(path.path).toContain('L ');
  });
});
