import { requireMembership } from '@/lib/auth';
import { razorpayRequest, razorpaySecretsReady } from '@/lib/razorpay-billing';

const headers = { 'Cache-Control': 'no-store' };
export async function POST() {
  if (process.env.RAZORPAY_CHECKOUT_ENABLED !== 'true' || !razorpaySecretsReady()) return Response.json({ error: 'Test billing is disabled' }, { status: 503, headers });
  const { supabase, organizationId, role } = await requireMembership('finance.read');
  if (role !== 'owner') return Response.json({ error: 'Owner required' }, { status: 403, headers });
  const { data: subscription } = await supabase.from('organization_subscriptions').select('provider_subscription_id,status,cancel_at_period_end').eq('organization_id', organizationId).single();
  if (!subscription?.provider_subscription_id || subscription.status !== 'active') return Response.json({ error: 'Active paid subscription required' }, { status: 409, headers });
  if (subscription.cancel_at_period_end) return Response.json({ status: 'already_scheduled' }, { headers });
  try {
    const result = await razorpayRequest(`/subscriptions/${subscription.provider_subscription_id}/cancel`, { method: 'POST', body: { cancel_at_cycle_end: true } });
    if (result.id !== subscription.provider_subscription_id) return Response.json({ error: 'Provider cancellation mismatch' }, { status: 503, headers });
    const { error } = await supabase.rpc('mark_billing_cancel_requested', { p_org: organizationId });
    if (error) return Response.json({ error: 'Cancellation needs reconciliation' }, { status: 503, headers });
    return Response.json({ status: 'scheduled' }, { headers });
  } catch { return Response.json({ error: 'Provider cancellation unavailable' }, { status: 503, headers }); }
}
