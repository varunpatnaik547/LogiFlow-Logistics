export type LocationPoint = {
  latitude: number | string;
  longitude: number | string;
  recorded_at: string;
  accuracy_m: number | string | null;
  source: string;
};

export function locationFreshness(recordedAt: string | null, now = Date.now()) {
  if (!recordedAt) return { label: 'No location reported', state: 'empty' as const };
  const age = now - Date.parse(recordedAt);
  if (!Number.isFinite(age)) return { label: 'Report time unavailable', state: 'unknown' as const };
  if (age < -60_000) return { label: 'Report time is ahead of server time', state: 'unknown' as const };
  const minutes = Math.max(0, Math.floor(age / 60_000));
  const ageLabel = minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)} hr ago` : `${Math.floor(minutes / 1440)} day${Math.floor(minutes / 1440) === 1 ? '' : 's'} ago`;
  return { label: `${minutes <= 15 ? 'Recent' : minutes <= 60 ? 'Delayed' : 'Stale'} · ${ageLabel}`, state: (minutes <= 15 ? 'recent' : minutes <= 60 ? 'delayed' : 'stale') as 'recent' | 'delayed' | 'stale' };
}

export function locationPath(points: LocationPoint[]) {
  const chronological = [...points].reverse().filter(point => Number.isFinite(Number(point.latitude)) && Number.isFinite(Number(point.longitude)));
  if (!chronological.length) return { path: '', markers: [] as { x: number; y: number }[] };
  const latitudes = chronological.map(point => Number(point.latitude));
  const longitudes = chronological.map(point => Number(point.longitude));
  const minLat = Math.min(...latitudes), maxLat = Math.max(...latitudes);
  const minLng = Math.min(...longitudes), maxLng = Math.max(...longitudes);
  const x = (longitude: number) => minLng === maxLng ? 160 : 20 + (longitude - minLng) / (maxLng - minLng) * 280;
  const y = (latitude: number) => minLat === maxLat ? 90 : 160 - (latitude - minLat) / (maxLat - minLat) * 140;
  const markers = chronological.map(point => ({ x: x(Number(point.longitude)), y: y(Number(point.latitude)) }));
  return { path: markers.map((point, index) => `${index ? 'L' : 'M'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' '), markers };
}
