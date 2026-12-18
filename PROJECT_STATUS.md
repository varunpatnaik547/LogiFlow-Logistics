# Project status

**Current phase:** Phase 1 complete on the user-confirmed disposable development Supabase project. Phase 2 has not begun. This is a verified SaaS foundation, not the full transport-management MVP.

The Supabase CLI calls this project's sole main branch “production.” The user confirmed the project itself is disposable development; it had zero public tables before the Phase 1 migrations. No customer production project or data was used.

## Completed foundation

Next.js App Router, Supabase Auth, verified registration, login, logout, password reset, organization onboarding and switching, owner invitations, a centralized permission matrix, protected routes, tenant-aware RLS, basic dashboard/team/settings, audit entries, and response security headers. Invitation tokens now appear in one-time form state on the owner page, not in the owner's URL.

## Applied migrations

- `202612170001_foundation.sql`: core tables, functions, triggers, indexes and RLS.
- `202612170002_membership_visibility.sql`: self-membership visibility and pre-existing Auth profile backfill.
- `202612170003_authenticated_reads.sql`: narrow authenticated SELECT grants required for PostgREST; no direct table write grants.

All three files passed PostgreSQL syntax parsing. Each push was preceded by a CLI dry run against the exact linked project ref; the final dry run reported the remote database up to date. No seed file was applied.

## Tests actually executed

### Database inventory

Read-only `scripts/verify-foundation.sql` reported no missing tables, functions, triggers, named indexes or policies; no RLS-disabled tables; no missing authenticated SELECT grants; and no unexpected authenticated INSERT, UPDATE or DELETE grants.

### Authentication and browser flows

- Two disposable accounts registered through the Auth API; both confirmation emails arrived and verified the accounts. Password sign-in worked for both.
- A third disposable account registered through the web form; its email link passed through `/auth/callback` and reached organization onboarding.
- Browser tests passed for anonymous protected-route redirect, owner login/dashboard/logout, organization creation and switching, and booking-executive team-page denial.
- Browser password reset passed end to end: request email, follow link through `/auth/callback`, update password, reject old password, accept new password.
- The hosted mailer returned `over_email_send_rate_limit` after two initial signup emails; the browser correctly displayed a retry message. A later email window completed the reset test.

### Tenant and permission isolation

Before inviting either account into the other's organization, two independent test organizations were created. Both accounts read their own organization; cross-tenant reads of organizations, memberships, settings, branches, invitations and audit logs returned no rows. Cross-tenant create, update, delete, switch and invite attempts were denied through direct REST/RPC calls. Anonymous organization creation was denied.

Matching-email invitation acceptance passed; invalid token, replay, and mismatched-email attempts were denied. Direct role elevation and profile writes were denied. An invited booking executive switched between authorized organizations but could not access the team page. A temporarily suspended membership could not read its organization or switch to it; the test membership was restored to active afterward.

### Local quality gates

TypeScript, scoped ESLint, Vitest (1 unit test), and a clean Next.js production build passed. Browser tests were rerun after security-header changes. Local HTTP responses had `nosniff`, frame denial, `no-referrer`, and restrictive Permissions-Policy; `X-Powered-By` was absent. The invitation form was tested after its token-handling change.

## Known limits

Phase 1 is complete as a foundation. Operational modules, private storage and storage RLS, subscription enforcement, customer/driver row assignment, rate limiting beyond Supabase defaults, a nonce-based CSP, platform administration, and full transport workflow tests belong to later phases. The hosted built-in email service allows only two emails per hour; production email delivery needs an approved provider.

`.env.local` contains only public project values and is ignored by Git. This mounted filesystem does not preserve restrictive Unix mode bits, so server secrets must not be stored here. Temporary test passwords and browser state were removed from `/tmp` after verification.

**Deployment:** No GitHub remote publication or Vercel deployment performed. **External paid integrations:** Disabled. **Next:** Phase 2 only when the user requests it.
