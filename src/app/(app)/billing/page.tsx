import { requireMembership } from '@/lib/auth';
import { RazorpayCheckout } from '@/components/razorpay-checkout';
import { razorpaySecretsReady } from '@/lib/razorpay-billing';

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
  const [{ data, error }, { data: plans }, { data: history }, { data: payments }, { data: subscription }, { data: openIntent }] = await Promise.all([
    supabase.rpc('organization_entitlements', { p_organization_id: organizationId }),
    supabase.from('saas_plans').select('code,name,monthly_price_paise,max_members,max_vehicles,max_monthly_bookings').order('monthly_price_paise'),
    supabase.from('subscription_history').select('id,event_type,old_plan_code,new_plan_code,old_status,new_status,created_at').eq('organization_id', organizationId).order('created_at', { ascending: false }).limit(20),
    supabase.from('saas_billing_events').select('id,event_type,amount_paise,occurred_at').eq('organization_id', organizationId).order('occurred_at', { ascending: false }).limit(20),
    supabase.from('organization_subscriptions').select('provider_subscription_id,cancel_at_period_end,status').eq('organization_id', organizationId).single(),
    supabase.from('billing_checkout_intents').select('request_key,plan_code,status').eq('organization_id', organizationId).in('status', ['pending', 'creating', 'created']).order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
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
    <section><h2 className="text-xl font-semibold mb-3">Monthly plans</h2><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{plans?.map(plan => <div className="card p-5" key={plan.code}><h3 className="font-semibold">{plan.name}</h3><p className="text-2xl mt-2">{plan.monthly_price_paise ? `₹${(plan.monthly_price_paise / 100).toLocaleString('en-IN')}` : 'Trial'}<span className="text-sm text-slate-500">{plan.monthly_price_paise ? '/month' : ''}</span></p><p className="text-sm mt-3 text-slate-600">{plan.max_members} users · {plan.max_vehicles} vehicles · {plan.max_monthly_bookings.toLocaleString('en-IN')} bookings/month</p></div>)}</div></section>
    {process.env.RAZORPAY_CHECKOUT_ENABLED === 'true' && razorpaySecretsReady() && <RazorpayCheckout plans={(plans ?? []).filter(plan => plan.code !== 'trial').map(plan => ({ code: plan.code, name: plan.name }))} canCancel={Boolean(subscription?.provider_subscription_id && subscription.status === 'active' && !subscription.cancel_at_period_end)} activePaid={Boolean(subscription?.provider_subscription_id && subscription.status === 'active')} openIntent={openIntent ?? null}/>}
    <section><h2 className="text-xl font-semibold mb-3">Subscription history</h2><div className="card p-5 text-sm space-y-2">{history?.map(event => <p key={event.id}>{new Date(event.created_at).toLocaleDateString('en-IN')} · {event.event_type} · {event.new_plan_code} / {event.new_status}</p>)}{!history?.length && <p className="text-slate-500">No changes recorded yet.</p>}</div></section>
    <section><h2 className="text-xl font-semibold mb-3">Billing history</h2><div className="card p-5 text-sm space-y-2">{payments?.map(payment => <p key={payment.id}>{new Date(payment.occurred_at).toLocaleDateString('en-IN')} · {payment.event_type} · ₹{(payment.amount_paise / 100).toLocaleString('en-IN')}</p>)}{!payments?.length && <p className="text-slate-500">No payments recorded.</p>}</div></section>
    {process.env.RAZORPAY_CHECKOUT_ENABLED !== 'true' && <p className="text-sm text-slate-600">Online checkout is disabled until Razorpay test-mode verification. You can view plan terms, but cannot purchase a plan here yet.</p>}
  </section>;
}
