import { requireUser } from '@/lib/auth';
import { providerPlanId } from '@/lib/razorpay-billing';

export async function GET() {
  const headers = { 'Cache-Control': 'no-store' };
  const { supabase } = await requireUser();
  const { data: admin } = await supabase.rpc('is_platform_admin');
  if (!admin) return Response.json({ error: 'Platform administrator required' }, { status: 403, headers });

  const missing = [
    process.env.RAZORPAY_TEST_MODE_ENABLED === 'true' ? null : 'RAZORPAY_TEST_MODE_ENABLED',
    process.env.RAZORPAY_CHECKOUT_ENABLED === 'true' || process.env.RAZORPAY_CHECKOUT_ENABLED === 'false' ? null : 'RAZORPAY_CHECKOUT_ENABLED',
    process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_') ? null : 'RAZORPAY_KEY_ID (test prefix)',
    process.env.RAZORPAY_KEY_SECRET ? null : 'RAZORPAY_KEY_SECRET',
    process.env.RAZORPAY_WEBHOOK_SECRET ? null : 'RAZORPAY_WEBHOOK_SECRET',
    process.env.SUPABASE_SERVICE_ROLE_KEY ? null : 'SUPABASE_SERVICE_ROLE_KEY',
    providerPlanId('starter') ? null : 'RAZORPAY_STARTER_PLAN_ID',
    providerPlanId('growth') ? null : 'RAZORPAY_GROWTH_PLAN_ID',
    providerPlanId('pro') ? null : 'RAZORPAY_PRO_PLAN_ID',
  ].filter((name): name is string => name !== null);
  return Response.json({ testModeConfigured: missing.filter(name => name !== 'RAZORPAY_CHECKOUT_ENABLED').length === 0, checkoutEnabled: process.env.RAZORPAY_CHECKOUT_ENABLED === 'true', missing }, { headers });
}
