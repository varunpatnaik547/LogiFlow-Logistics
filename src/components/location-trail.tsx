'use client';

import { useEffect, useState } from 'react';
import { locationFreshness, locationPath, type LocationPoint } from '@/lib/location-history';

export function LocationTrail({ points, lastPoint = points[0] }: { points: LocationPoint[]; lastPoint?: LocationPoint }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
  const freshness = now === null ? { label: 'Checking freshness' } : locationFreshness(lastPoint?.recorded_at ?? null, now);
  const { path, markers } = locationPath(points);
  return <div className="space-y-4 min-w-0">
    {lastPoint ? <div className="rounded-lg border bg-slate-50 p-4 text-sm" aria-label="Last reported location">
      <p className="font-semibold">{freshness.label}</p>
      <p className="mt-1 break-all">{lastPoint.latitude}, {lastPoint.longitude}</p>
      <p className="text-slate-600"><time dateTime={lastPoint.recorded_at}>{new Date(lastPoint.recorded_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</time> IST · {lastPoint.source.replaceAll('_', ' ')}{lastPoint.accuracy_m !== null ? ` · ±${lastPoint.accuracy_m} m` : ''}</p>
    </div> : <p className="text-sm text-slate-500">No driver-reported location yet.</p>}
    {markers.length > 0 && <figure className="min-w-0"><div className="w-full overflow-hidden rounded-lg border bg-slate-50"><svg viewBox="0 0 320 180" role="img" aria-label={`Connected trail of ${markers.length} reported location ${markers.length === 1 ? 'point' : 'points'}`} className="block w-full h-auto max-h-80">
      {markers.length > 1 && <path d={path} fill="none" stroke="#0f766e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>}
      {markers.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r={index === markers.length - 1 ? 6 : 4} fill={index === markers.length - 1 ? '#0f766e' : '#64748b'}/>)}
    </svg></div><figcaption className="text-xs text-slate-500 mt-2">Schematic connection between reported coordinates. No basemap, routing, or continuous tracking.</figcaption></figure>}
    {points.length > 0 && <div><h3 className="font-semibold text-sm">Reported points</h3><ol className="mt-2 space-y-2">{points.map((point, index) => <li key={`${point.recorded_at}-${index}`} className="text-sm border-t pt-2 break-words"><time dateTime={point.recorded_at}>{new Date(point.recorded_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</time><span className="block text-slate-600 break-all">{point.latitude}, {point.longitude} · {point.source.replaceAll('_', ' ')}{point.accuracy_m !== null ? ` · ±${point.accuracy_m} m` : ''}</span></li>)}</ol></div>}
  </div>;
}
