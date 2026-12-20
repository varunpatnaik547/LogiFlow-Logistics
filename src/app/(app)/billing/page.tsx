import { requireMembership } from '@/lib/auth';

type Entitlements = {
  plan_code: string;
  subscription_status: string;
  period_ends_at: string;
  max_members: number;
  max_vehicles: number;
  max_monthly_bookings: number;
  current_members: number;
  current_vehicles: number;
  current_monthly_bookings: number;
  can_create: boolean;
};

export default async function BillingPage() {
  const { supabase, organizationId, role } = await requireMembership('finance.read');
  if (role !== 'owner') return <p>Owner access required.</p>;
  const { data, error } = await supabase.rpc('organization_entitlements', { p_organization_id: organizationId });
  if (error) return <p role="alert">Billing information is temporarily unavailable.</p>;
  const info = (data?.[0] ?? null) as Entitlements | null;
  if (!info) return <p role="alert">No subscription found for this organization.</p>;
  const usage = [
    ['Members', info.current_members, info.max_members],
    ['Vehicles', info.current_vehicles, info.max_vehicles],
    ['Bookings this month', info.current_monthly_bookings, info.max_monthly_bookings],
  ] as const;
  return <section className="space-y-6">
    <div><h1 className="text-3xl font-bold">Plan and usage</h1><p className="mt-2 text-slate-600">Your organization&apos;s current subscription.</p></div>
    <div className="card p-6"><p className="font-semibold capitalize">{info.plan_code} · {info.subscription_status}</p><p className="mt-2">Period ends {new Date(info.period_ends_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>{!info.can_create && <p role="status" className="mt-2 text-amber-800">The current subscription period has ended. Contact support for renewal.</p>}</div>
    <div className="grid gap-4 sm:grid-cols-3">{usage.map(([label, current, limit]) => <div className="card p-5" key={label}><p className="text-slate-600">{label}</p><p className="mt-2 text-2xl font-semibold">{current} / {limit}</p></div>)}</div>
    <p className="text-sm text-slate-600">Online subscription checkout is not available yet. Existing operations continue while billing activation is being integrated.</p>
  </section>;
}
