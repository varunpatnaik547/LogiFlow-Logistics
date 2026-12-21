# Razorpay test-mode activation checklist

The integration is disabled by default. `RAZORPAY_TEST_MODE_ENABLED` and `RAZORPAY_CHECKOUT_ENABLED` both default to false. The webhook accepts test events only when the server has all required process secrets. Checkout has a separate flag and stays off while reconciliation is verified.

## Secure local configuration

Create a file outside the mounted project at `/home/varun/.config/logiflow/razorpay-test.env`. Run `install -d -m 700 /home/varun/.config/logiflow`, then `touch /home/varun/.config/logiflow/razorpay-test.env && chmod 600 /home/varun/.config/logiflow/razorpay-test.env`, and edit it locally. Do not paste its contents into chat, terminal command arguments, `.env.local`, Git, or logs. Use these names:

```dotenv
RAZORPAY_TEST_MODE_ENABLED=true
RAZORPAY_CHECKOUT_ENABLED=false
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...
RAZORPAY_STARTER_PLAN_ID=plan_...
RAZORPAY_GROWTH_PLAN_ID=plan_...
RAZORPAY_PRO_PLAN_ID=plan_...
SUPABASE_SERVICE_ROLE_KEY=...
```

The server process may load this file with `set -a; . /home/varun/.config/logiflow/razorpay-test.env; set +a` before `pnpm start`; only use that command in a trusted local terminal. Do not use `set -x`. Keep `RAZORPAY_CHECKOUT_ENABLED=false` until the reviewed sandbox reconciliation tests pass. The publishable `rzp_test_` key ID may be sent to the browser; key secret, webhook secret and Supabase service-role key must remain server-only.

For a local callback, start the production app on `127.0.0.1:3006` with the external environment file loaded and `RAZORPAY_TEST_MODE_ENABLED=true`. In a second terminal run `node scripts/phase7-webhook-proxy.mjs`. Expose **only port 3007** with `cloudflared tunnel --url http://127.0.0.1:3007`; do not tunnel the app's port 3006. The proxy returns 404 for every path except a POST to the webhook route, limits payload size, and forwards the raw signed body. The temporary HTTPS address changes on tunnel restart, so update the Razorpay Test Mode webhook URL before further tests. Keep the tunnel running during webhook delivery.

1. In the Razorpay dashboard **Test Mode**, create monthly INR provider plans at ₹999, ₹2,499 and ₹4,999. Enter the returned `plan_...` IDs in the external file. The development test plans were created and price-verified on 2026-12-21; retain their IDs from the external file. The checkout route fetches each provider plan and verifies interval, currency and paise amount against the approved database catalog before creating a subscription.
2. Configure a public HTTPS development webhook URL ending in `/api/billing/razorpay/webhook`, with the same secret stored in the external file. Subscribe to `subscription.activated`, `subscription.charged`, `subscription.halted`, `subscription.paused`, `subscription.cancelled`, `subscription.completed`, `refund.processed` and `refund.failed`. The receiver verifies the raw-body HMAC before parsing and records provider event IDs transactionally. Use only a development callback URL.
3. Run normal-owner checkout, authorization, first charge, renewal, failed charge, cancellation, refund, duplicate webhook, reordered webhook and cross-tenant tests against the actual sandbox. The checkout callback verifies payment signature and fetches provider status but does not grant paid access; a signed and committed webhook does. Keep live keys and real payments disabled.

No production payment keys or real charges are needed for development verification. See Razorpay's [test subscription guide](https://razorpay.com/docs/payments/subscriptions/test/) and [webhook guidance](https://razorpay.com/docs/webhooks/).

## Vercel Test Mode callback

For a Vercel deployment connected to GitHub, push the verified billing commit to the deployed branch first. In Vercel Project Settings → Environment Variables, set the following in the deployed environment: `RAZORPAY_TEST_MODE_ENABLED=true`, `RAZORPAY_CHECKOUT_ENABLED=false`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, the three `RAZORPAY_*_PLAN_ID` values, and `SUPABASE_SERVICE_ROLE_KEY`. The Supabase URL and public key must target the confirmed disposable development project. Copy secret values locally from the protected external file into Vercel's secret fields; never put them in `.env.local`, Git, logs, or chat. Redeploy after changing environment variables.

Before triggering a new provider event, send an unsigned POST with `{}` to the deployed `/api/billing/razorpay/webhook`: HTTP 401 means the test-only handler is active and rejecting the missing signature. HTTP 404 means the route is absent from the deployed commit; HTTP 503 means the server configuration is incomplete. Keep checkout disabled while testing webhook delivery and reconciliation.
