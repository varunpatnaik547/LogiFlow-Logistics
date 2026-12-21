import { requireMembership } from '@/lib/auth';
import { providerPlanId, razorpayRequest, razorpaySecretsReady } from '@/lib/razorpay-billing';
import { supabaseService } from '@/lib/supabase/service';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  if (process.env.RAZORPAY_CHECKOUT_ENABLED !== 'true' || !razorpaySecretsReady()) return Response.json({ error: 'Test checkout is disabled' }, { status: 503, headers });
  const { supabase, organizationId, role } = await requireMembership('finance.read');
  if (role !== 'owner') return Response.json({ error: 'Owner required' }, { status: 403, headers });
  let input: { plan?: string; requestKey?: string };
  try { input = await request.json(); } catch { return Response.json({ error: 'Invalid request' }, { status: 400, headers }); }
  const code = input.plan ?? '', requestKey = input.requestKey ?? '';
  const providerPlan = providerPlanId(code);
  if (!providerPlan || !uuid.test(requestKey)) return Response.json({ error: 'Invalid plan or request' }, { status: 400, headers });
  const { data: plan, error: planError } = await supabase.from('saas_plans').select('monthly_price_paise').eq('code', code).single();
  if (planError || !plan || plan.monthly_price_paise <= 0) return Response.json({ error: 'Plan unavailable' }, { status: 400, headers });
  try {
    const provider = await razorpayRequest(`/plans/${providerPlan}`);
    const item = provider.item as Record<string, unknown> | undefined;
    if (provider.period !== 'monthly' || provider.interval !== 1 || item?.currency !== 'INR' || item?.amount !== plan.monthly_price_paise) return Response.json({ error: 'Provider plan does not match approved price' }, { status: 503, headers });
  } catch { return Response.json({ error: 'Provider plan could not be verified' }, { status: 503, headers }); }
  const { data: intentId, error: beginError } = await supabase.rpc('begin_billing_checkout', { p_org: organizationId, p_plan: code, p_request_key: requestKey });
  if (beginError) return Response.json({ error: 'Checkout unavailable for this organization' }, { status: 409, headers });
  const { data: intent } = await supabase.from('billing_checkout_intents').select('status,provider_subscription_id,plan_code').eq('id', intentId).eq('organization_id', organizationId).single();
  if (!intent || intent.plan_code !== code) return Response.json({ error: 'Checkout unavailable' }, { status: 409, headers });
  if (intent.status === 'created' && intent.provider_subscription_id) return Response.json({ subscriptionId: intent.provider_subscription_id, keyId: process.env.RAZORPAY_KEY_ID }, { headers });
  if (intent.status !== 'pending') return Response.json({ error: 'Checkout creation is already in progress' }, { status: 409, headers });
  const service = supabaseService();
  const claim = await service.rpc('claim_billing_checkout_creation', { p_intent: intentId });
  if (claim.error || claim.data !== true) return Response.json({ error: 'Checkout creation is already in progress' }, { status: 409, headers });
  let subscriptionId: string | null = null;
  try {
    const created = await razorpayRequest('/subscriptions', { method: 'POST', body: { plan_id: providerPlan, total_count: 12, customer_notify: false, notes: { organization_id: organizationId, intent_id: intentId } } });
    if (typeof created.id !== 'string' || !/^sub_[A-Za-z0-9]{6,64}$/.test(created.id) || created.plan_id !== providerPlan) throw Error('Invalid provider response');
    subscriptionId = created.id;
    const bound = await service.rpc('bind_billing_provider_subscription', { p_intent: intentId, p_provider_plan: providerPlan, p_provider_subscription: subscriptionId });
    if (bound.error) throw Error('Database binding failed');
    return Response.json({ subscriptionId, keyId: process.env.RAZORPAY_KEY_ID }, { headers });
  } catch (error) {
    if (!subscriptionId && error instanceof Error && /^Razorpay test API returned 4\d\d$/.test(error.message)) {
      await service.rpc('mark_billing_checkout_failed', { p_intent: intentId });
    }
    // An uncertain provider request stays claimed. Recreating it could create
    // another billable subscription. Operators must reconcile it explicitly.
    return Response.json({ error: 'Checkout creation needs reconciliation; no retry was started' }, { status: 503, headers });
  }
}
