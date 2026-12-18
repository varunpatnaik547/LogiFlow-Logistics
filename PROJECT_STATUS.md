# Project status

**Current phase:** Phases 1 and 2 complete; Phase 3 in progress on the user-confirmed disposable development Supabase project. This is not the full transport-management MVP.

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

Phase 1 is complete as a foundation. Operational bookings/trips, subscription enforcement, customer/driver row assignment for those future operations, rate limiting beyond Supabase defaults, a nonce-based CSP, platform administration, and full transport workflow tests belong to later phases. The hosted built-in email service allows only two emails per hour; production email delivery needs an approved provider.

`.env.local` contains only public project values and is ignored by Git. This mounted filesystem does not preserve restrictive Unix mode bits, so server secrets must not be stored here. Temporary test passwords and browser state were removed from `/tmp` after verification.

## Phase 2 master data and private documents

Applied `202612180001_phase2_master_data.sql` and `202612180002_phase2_maintenance_and_expiry.sql` to the same confirmed development project. Both were parsed and dry-run before application. The schema contains customers, shipping addresses, vendors, drivers, vehicles, vehicle maintenance/service records, master document metadata and branch write policies. Tenant composite foreign keys, audit/updated-at triggers, role-aware RLS, constrained money/status/date fields, and a private `master-documents` bucket are active. The final remote migration dry run reported up to date.

The app supports create/read/update/delete for the five master areas, customer shipping addresses and vehicle service records; primary-field search and status filters; customer CSV preview/import/export; private PDF/image upload with size/MIME/signature checks; issue/expiry dates, a 30-day expiry view, deletion, and 60-second signed links. Uploads use a CSRF-protected Server Action with active-organization authorization. CSV import writes 1–100 validated rows in one database insert; exports escape spreadsheet formulas.

### Live Phase 2 tests actually executed

- Two new disposable users registered through normal Supabase Auth, received and consumed email verification links, signed in with passwords, and created separate organizations. No service-role credentials were used in RLS tests.
- Direct Supabase API integration suite: owner create/read/update/delete passed for customers, customer addresses, vendors, drivers, vehicles, branches, vehicle maintenance and document metadata. For each type, the other organization's read returned zero rows, a distinct valid insert returned PostgreSQL RLS denial `42501`, and update/delete affected zero rows. Cross-tenant vehicle→driver/vendor, address→customer, maintenance→vehicle and document→customer foreign keys were rejected. Creator spoofing, tenant identity changes, invalid customer input, invalid maintenance completion and invalid document dates were rejected. A second fresh pair of verified users reran the stricter insert assertions after the first test review found that duplicate keys could have masked denial causes.
- Private storage: owner upload, download, signed URL generation and delete passed. The other authenticated organization could not generate a signed URL, download, upload or delete the file. Anonymous customer writes were denied and private storage listed no objects.
- Role tests using normal invited sessions: operations manager could read/write customers and branches; booking executive could read/write customers but could not write branches; accountant could read but not write customers; driver and customer could not read or write master records. Browser checks confirmed booking executive, accountant, driver and customer page access matched those rules.
- Browser suite passed master record creation, address and maintenance creation, private upload and signed link, forged-PDF rejection, CSV export, CSV preview/import, search, customer update/delete and document expiry alert. The alert test restored the document's original date afterward.
- Read-only `scripts/verify-phase2.sql` found no missing tables/policies/storage policies or RLS-disabled Phase 2 tables; it counted eight composite tenant foreign keys and 21 application triggers, and confirmed the bucket is private. TypeScript, scoped ESLint, six Vitest tests, the integration scripts, browser scripts and the Next.js production build passed.

### Known limits

The master lists show at most 100 records per page and the expiry view shows 200; pagination is still needed for larger tenants. CSV import accepts 100 rows per file, and export caps at 50,000 rows. Expiry alerts are in-app only; automatic notifications require a later notification adapter. Customer ledger, shipment/invoice history, vendor settlement, fleet utilization, tyre/breakdown analytics and assignment conflict prevention depend on operations and finance phases. The development mailer rate limit can delay new test-account creation. Remote `db lint` reported an existing `extensions.apply_pg_net_grants` error about a missing `extensions.grant_pg_net_api_access` function; no Phase 2 `public` function issues were reported.

Disposable fictional browser test records remain in the development organizations for inspection. Temporary test passwords were removed from `/tmp` after verification; the test scripts require fresh local credentials for another authenticated run. No credentials were committed.

## Phase 3 work in progress (not complete)

Applied `202612180003_phase3_operations.sql` to the same confirmed development project. The migration adds tenant numbering sequences, bookings, trips, trip cargo allocations, trip events, lorry receipts and LR events. It uses tenant composite foreign keys, RLS, no direct client write grants, and authenticated RPCs for booking creation/confirmation, trip creation/assignment/transitions, cargo allocation/removal and LR issue/cancellation. Numbering increments inside a database transaction; allocation checks booking quantity and vehicle capacity; assignment serializes vehicle/driver selection and checks overlapping schedules. Initial booking, trip, allocation, timeline and printable LR pages are implemented.

**Tests actually run:** The migration parsed and was dry-run against the exact development project before application. Its first apply attempt hit a PL/pgSQL syntax error; the transaction rolled back with zero Phase 3 tables, and the corrected migration applied successfully. A final dry run showed the remote up to date. Read-only `scripts/verify-phase3.sql` found all seven Phase 3 tables, ten functions, six read policies, eleven composite tenant foreign keys and RLS on every Phase 3 table, with zero authenticated direct write grants. Anonymous direct API reads returned no booking rows; direct booking insert and `create_trip` RPC were denied. TypeScript, scoped ESLint, six existing unit tests, and a production build passed.

**Still required before Phase 3 completion:** Execute `scripts/phase3-integration.mjs` with two normal verified test users and inspect any failures; test concurrent numbering, assignment and allocation under load; run authenticated browser booking/trip/LR workflows; generate a directly downloadable LR PDF; add booking duplication/history and route stop UI; verify state and booking status synchronization through delivery; document recovery for cancelled allocations and LR amendments. The current LR page offers browser print/save as PDF, but direct PDF download is not yet implemented. No Phase 3 operational module is claimed complete.

For a local authenticated test without sharing credentials in chat, register and verify two disposable users in the development app. Create `/tmp/logiflow-phase3-test-users.json` on your machine containing `{"a":{"email":"FIRST_TEST_EMAIL","password":"FIRST_TEST_PASSWORD"},"b":{"email":"SECOND_TEST_EMAIL","password":"SECOND_TEST_PASSWORD"}}`, run `chmod 600 /tmp/logiflow-phase3-test-users.json`, then run `node scripts/phase3-integration.mjs` from the repository with Node 24. Delete that file after testing. The script creates fictional development organizations and records; do not run it against a production project.

**Deployment:** Phase 2 is present on GitHub `main`; Phase 3 work is local only. No Vercel deployment or customer production database work. **External paid integrations:** Disabled. **Next:** Finish Phase 3 verification before Phase 4.
