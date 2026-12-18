# Security model and risks

Tenant membership is enforced by PostgreSQL RLS and security-definer functions. The app checks sessions via `auth.getUser()`, then verifies an active organization membership and permission on the server. The client cannot directly update roles, organization status, or audit logs. Organization creation and switching validate authenticated identity. Invitation acceptance checks the verified account email and stores only a hash of the bearer token.

Risks to resolve before production: test RLS using two real Supabase identities; verify SQL migration on a clean project; add rate limits to authentication/invitation endpoints; add a nonce-based CSP; define invitation revocation and owner recovery; add private storage policies before uploads; add audit events for all sensitive future operations; use HTTPS and set Supabase redirect allowlists; scan dependencies. The invitation link is returned in form state rather than the owner page URL. The recipient link still carries a one-time bearer token, so keep no-referrer enabled and avoid logging full URLs. Move delivery to an approved email adapter before production. The current foundation is not production-ready.

Later modules must test cross-tenant access, suspended memberships, driver/customer assignment, financial immutability, webhook idempotency, storage isolation, formula injection, and file signatures. Never expose service-role or paid-integration credentials to browser code.

Phase 1 responses now set `nosniff`, frame denial, `no-referrer`, and restrictive camera/microphone/geolocation policies. The no-referrer policy limits leakage of manually shared invitation tokens. Driver location features must explicitly review the geolocation policy in a later phase.
