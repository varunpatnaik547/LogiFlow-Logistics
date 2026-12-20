import { notFound } from 'next/navigation';
import { publicTrackingSnapshot } from '@/lib/public-tracking';

export default async function PublicTracking({params}:{params:Promise<{token:string}>}){
 const result=await publicTrackingSnapshot((await params).token);
 if(result.kind==='missing')notFound();
 if(result.kind==='limited')return <main className="max-w-xl mx-auto p-8"><h1 className="text-2xl font-bold">Please try again shortly</h1><p className="mt-3">This tracking link has reached its request limit.</p></main>;
 if(result.kind==='error')return <main className="max-w-xl mx-auto p-8"><h1 className="text-2xl font-bold">Tracking unavailable</h1></main>;
 return <main className="max-w-xl mx-auto p-8"><h1 className="text-2xl font-bold">Shipment tracking</h1><div className="card p-6 mt-6"><p className="text-slate-500 text-sm">Current status</p><p className="text-xl font-semibold mt-1">{result.data.status}</p><p className="text-sm mt-4">Expected delivery: {result.data.expected_delivery??'Not available'}</p></div><p className="text-xs text-slate-500 mt-4">Updates depend on information recorded by the transport provider.</p></main>;
}
