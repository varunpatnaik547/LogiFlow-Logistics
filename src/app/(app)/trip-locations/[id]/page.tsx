import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { LocationTrail } from '@/components/location-trail';
import { requireUser } from '@/lib/auth';

const pageSize = 100;

export default async function TripLocations({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const tripId = z.uuid().safeParse((await params).id);
  if (!tripId.success) notFound();
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase.from('profiles').select('active_organization_id').eq('id', user.id).single();
  const organizationId = profile?.active_organization_id;
  if (!organizationId) redirect('/onboarding');
  const { data: membership } = await supabase.from('organization_members').select('role,status').eq('organization_id', organizationId).eq('user_id', user.id).single();
  if (membership?.status !== 'active' || !['owner', 'operations_manager', 'driver'].includes(membership.role)) notFound();
  if (membership.role === 'driver') {
    const { data: assigned, error } = await supabase.rpc('is_assigned_driver', { p_org: organizationId, p_trip: tripId.data });
    if (error || !assigned) notFound();
  }
  const { data: trip } = await supabase.from('trips').select('id,trip_number,origin,destination').eq('organization_id', organizationId).eq('id', tripId.data).single();
  if (!trip) notFound();
  const rawPage = Number((await searchParams).page ?? '1');
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 10000 ? rawPage : 1;
  const [{ data: points, count, error }, { data: latest, error: latestError }] = await Promise.all([
    supabase.from('vehicle_locations').select('latitude,longitude,recorded_at,accuracy_m,source', { count: 'exact' })
      .eq('organization_id', organizationId).eq('trip_id', tripId.data)
      .order('recorded_at', { ascending: false }).order('id', { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1),
    supabase.from('vehicle_locations').select('latitude,longitude,recorded_at,accuracy_m,source')
      .eq('organization_id', organizationId).eq('trip_id', tripId.data)
      .order('recorded_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (error || latestError) return <p role="alert">Could not load trip locations.</p>;
  const pages = Math.max(1, Math.ceil((count ?? 0) / pageSize));
  const back = membership.role === 'driver' ? `/driver/trips/${trip.id}` : `/trips/${trip.id}/driver-operations`;
  return <div className="max-w-4xl mx-auto min-w-0 space-y-5">
    <Link href={back} className="text-teal-700">← Trip</Link>
    <header><h1 className="text-3xl font-bold">Trip location history</h1><p className="text-slate-600 mt-2">{trip.trip_number} · {trip.origin} → {trip.destination}</p></header>
    <section className="card p-4 sm:p-6 min-w-0"><h2 className="font-semibold mb-3">Driver-reported locations</h2><LocationTrail points={points ?? []} lastPoint={latest ?? undefined}/></section>
    <nav aria-label="Location history pages" className="flex flex-wrap gap-4 text-sm">{page > 1 && <Link href={`/trip-locations/${trip.id}?page=${page - 1}`} className="text-teal-700">Previous</Link>}<span>Page {page} of {pages} · {count ?? 0} reports</span>{page < pages && <Link href={`/trip-locations/${trip.id}?page=${page + 1}`} className="text-teal-700">Next</Link>}</nav>
  </div>;
}
