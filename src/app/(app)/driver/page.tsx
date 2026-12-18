import Link from 'next/link';
import { redirect } from 'next/navigation';
import { DriverPwaRegister } from '@/components/driver-pwa-register';
import { requireMembership } from '@/lib/auth';
export default async function DriverHome(){
 const {supabase,organizationId,role}=await requireMembership('driver.trips.read');if(role!=='driver')redirect('/forbidden');
 const {data:trips,error}=await supabase.from('trips').select('id,trip_number,origin,destination,status,planned_departure,planned_arrival').eq('organization_id',organizationId).order('planned_departure',{ascending:false}).limit(100);
 if(error)throw new Error('Could not load assigned trips');const active=trips?.filter(t=>!['cancelled','closed','settled','pod_verified'].includes(t.status))??[];const history=trips?.filter(t=>!active.includes(t))??[];
 return <div className="max-w-2xl mx-auto"><DriverPwaRegister/><h1 className="text-3xl font-bold">My trips</h1><p className="text-slate-600 mt-2">Only trips assigned to your linked driver record appear here.</p><section className="mt-6"><h2 className="text-xl font-semibold mb-3">Current trips</h2>{active.length?active.map(t=><Link key={t.id} href={`/driver/trips/${t.id}`} className="card block p-5 mb-3 min-h-24"><strong className="text-lg">{t.trip_number}</strong><p className="mt-2">{t.origin} → {t.destination}</p><p className="text-sm text-teal-700">{t.status.replaceAll('_',' ')}</p></Link>):<p className="card p-5 text-slate-500">No current assigned trips.</p>}</section><section className="mt-7"><h2 className="text-xl font-semibold mb-3">Trip history</h2>{history.map(t=><Link key={t.id} href={`/driver/trips/${t.id}`} className="card block p-4 mb-2"><strong>{t.trip_number}</strong> · {t.status.replaceAll('_',' ')}<p className="text-sm">{t.origin} → {t.destination}</p></Link>)}</section></div>;
}
