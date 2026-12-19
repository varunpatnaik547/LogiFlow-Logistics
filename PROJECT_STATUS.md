# Project status

**Current phase:** Phases 1 through 4 complete on the user-confirmed disposable development Supabase project. Phase 5 is in progress; this is not the full transport-management MVP.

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

## Phase 3 transport operations — complete on development project

Applied the reviewed and dry-run migrations `202612180003_phase3_operations.sql` through `202612180007_phase3_trigger_function_privileges.sql` to the same confirmed disposable development project. They provide tenant-scoped booking, trip, cargo allocation, route-stop, booking-history, LR and LR-history records; transactional per-tenant numbering; booking status synchronization; role-checked RPCs; and audit history for cancellation and amendments. Cancelled cargo allocations remain as history. The direct LR PDF endpoint uses the signed-in user's organization, checks tenant membership and returns a private download. The font is bundled under its OFL license. No service-role key was used for application or RLS tests.

**Live normal-user integration:** `node scripts/phase3-integration.mjs` passed **45 assertions** with two verified users and independent organizations. The tests created real fictional development records and exercised tenant booking/LR numbering, PostgreSQL numeric freight, concurrent booking and LR number generation, concurrent overlapping vehicle/driver assignment, concurrent capacity allocation, booking quantity limits, cross-tenant reads and RPCs, composite customer relation denial, direct table-write denial, invalid state transitions, booking duplication/history, cancellation and retained allocation history, route-stop arrival/departure, LR amendment/versioning, delivery status synchronization and booking-executive role restrictions. Cross-tenant booking, LR, event, route-stop and allocation access was denied through direct Supabase API calls. The other tenant remained isolated after a role invitation.

**Live production-build browser:** `TEST_APP_URL=http://localhost:3002 node scripts/phase3-browser.mjs` passed **14 assertions**. It covered booking creation, duplication/history, confirmation, trip creation, route-stop creation and arrival/departure, vehicle/driver assignment, cargo allocation, LR issue, direct `%PDF-` download, cross-tenant authenticated PDF denial (HTTP 404), LR amendment, trip delivery with booking status synchronization, and booking cancellation. An anonymous direct PDF request redirected to login (HTTP 307). The browser test used a normal signed-in session, not a service-role credential. Several early browser runs exposed test waits that raced server-action navigation; waits were corrected and the complete final run passed.

**Final quality and security:** TypeScript, ESLint (zero errors, one existing `postcss.config.mjs` warning), six Vitest tests, and the Next.js production build passed. The read-only remote inventory reported all nine Phase 3 tables and required functions, RLS enabled, eight read policies, 13 composite tenant foreign keys, and zero direct authenticated table-write grants. Remote SQL lint found no `public` function issues; it still reports an existing `extensions.apply_pg_net_grants` missing-function error. The hosted security advisor showed no anonymous trigger-function execution after privilege hardening. Its remaining warnings are for 22 intentionally exposed, role-checked authenticated RPCs and the project's disabled leaked-password protection setting. Final remote migration dry run reported up to date.

**Known limits:** The LR PDF is an operational record; legal and tax suitability needs professional review before external use. The development project uses the hosted Auth mailer and has leaked-password protection disabled. Phase 2 list pagination and notification limits remain. Fictional development fixtures were retained for inspection. No production customer data was used.

**Test credential rotation:** The user ran `scripts/rotate-phase3-test-passwords.mjs` in their unrestricted terminal and supplied successful output for both accounts: password changes, verification of new passwords, rejection of old passwords, global refresh-session revocation and removal of the original credentials file. The assistant independently verified file existence/permissions only: the original file is absent and the new recovery file has mode 0600. Save the new credentials securely and delete the temporary recovery file afterward. No password values were displayed or committed. Previously issued access tokens can remain valid until their expiry. The earlier assistant attempt was blocked by DNS before authentication and made no account changes.

**Deployment:** Phase 3 is committed locally. No Vercel deployment or customer production database work. **External paid integrations:** Disabled. **Next:** Phase 4 verification is documented below.

## Phase 4 driver operations — complete on development project

Applied reviewed, parsed and dry-run migrations `202612180008_phase4_driver_operations.sql` through `202612180010_phase4_idempotency_and_pod_quantity.sql`, plus `202612190001_phase4_member_suspension.sql`, to the confirmed disposable development project. They add explicit driver-account links, assigned-trip read policies, narrow driver RPCs for trip status, location, issues, expenses and POD, numeric expense amounts, private evidence storage, manager POD review, and a verified-POD gate before `pod_verified`. The owner can suspend or restore a member through an audited RPC. The mobile portal shows assigned trips, pickup/delivery details, actual reported locations, expenses, issues and POD history; it has receipt/POD uploads, an installable PWA shell and an idempotent offline draft queue for non-file submissions. No background GPS collection is enabled.

**Live normal-user integration:** `node scripts/phase4-integration.mjs` passed **48 assertions** with two verified users, two independent organizations, an invited linked driver and real fictional development records. It verified direct identity-link writes denied, manager linking, assigned-trip RLS across trips/bookings/vehicles/allocations, direct table-write denial, role restrictions, driver state transitions, booking delivery synchronization, numeric expense validation, location/issue/expense idempotency and conflict rejection, private receipt upload and signed links, anonymous signed-link denial, cross-tenant evidence upload denial, POD quantity validation, manager rejection/resubmission/verification, and the mandatory POD gate. An owner then suspended the driver and normal authenticated API calls lost trip, location, expense, POD, receipt signed-URL, POD signed-URL and receipt download access. The membership was restored in a `finally` block, and authorized access returned. No service-role credentials were used for RLS or storage tests.

**Mobile production-build browser:** `TEST_APP_URL=http://localhost:3003 node scripts/phase4-browser.mjs` passed **12 assertions** at a 390px viewport. It covered only-assigned-trip visibility and direct unauthorized trip denial, trip start and state progression, the PWA manifest, manual location reporting, offline issue draft and retry, decimal expense submission, private receipt upload, POD image and receiver acknowledgement, and manager POD verification. The script creates a fresh trip through normal owner RPCs for each run. Anonymous production-build checks returned HTTP 307 for driver and evidence pages, HTTP 401 for the submission API, and HTTP 200 for the manifest and offline shell. Earlier browser reruns exposed test navigation waits and a reusable fixture; those test issues were fixed and the final full run passed.

**Final quality and security:** TypeScript, full ESLint (zero errors, one existing `postcss.config.mjs` warning), six Vitest tests and the Next.js production build passed. PostgreSQL syntax parsing passed for all four Phase 4 migrations; each was dry-run before application, and a final remote dry run reported no pending migrations. Read-only `scripts/verify-phase4.sql` found all four new tables and required functions, RLS on all four, seven assigned-trip read policies, four Phase 4 read policies, four evidence storage policies, seven composite tenant foreign keys, zero direct authenticated writes and a private bucket. Remote SQL lint found no `public` function issues; the existing `extensions.apply_pg_net_grants` missing-function error remains. The hosted security advisor reported 31 intentionally exposed, role-checked authenticated definer RPCs and the project's disabled leaked-password protection setting; no anonymous trigger-function execution warning remained.

**Known limits:** Expense approvals, advances and settlements are Phase 5. Offline drafts work in an already-open page; the service worker serves a generic offline shell but has no background sync. Browser location is user-initiated only and does not offer continuous tracking. The location trail uses actual reported coordinates in a local schematic view without a geographic basemap or external map provider; automatic location retention and purge are not scheduled. Evidence upload and its metadata RPC span separate services: server actions attempt cleanup on database failure, but a broken network can leave an orphan object. Hindi labels exist in the quick-action translation dictionary; full portal localization is unfinished. These items need review before production use. Fictional development fixtures remain for inspection. No customer production data was used; credentials stayed in a user-owned mode-0600 file outside Git and were never printed or committed.

**Deployment:** No Vercel deployment or customer production database work. **External paid integrations:** Disabled. **Next:** Continue Phase 5 below.

## Phase 5 financial operations — in progress

Applied the parsed and dry-run migration `202612190002_phase5_expense_approvals_and_advances.sql` to the same confirmed disposable development project. It adds an append-only expense review history and a driver advance ledger with precise PostgreSQL `numeric(15,2)` amounts, unique tenant payment references, reversal reasons, composite tenant foreign keys, RLS and direct-write revocation. Role-checked transactional RPCs review expenses, record advances and reverse advances. The manager trip page can review submitted expenses; owners and accountants can record and reverse advances through the new ledger page. No service-role credentials were used.

**Live authenticated checks:** `node scripts/phase5-opening-integration.mjs` passed **17 assertions** with two verified normal user sessions and two independent new organizations. It covered cross-tenant reads, direct insert/update/delete denial, foreign RPC denial, fractional-paise rejection, duplicate reference rejection, retained reversal history, accountant role access, audited expense review and final-state immutability. The read-only remote inventory found two tables, two RLS-enabled tables, two read policies, three composite tenant foreign keys, three RPCs and zero authenticated direct-write grants. Final migration dry run reported up to date.

**Local checks:** TypeScript, ESLint (zero errors, one existing `postcss.config.mjs` warning) and six Vitest tests passed. The Next.js production build passed.

**Outstanding Phase 5 work:** Driver reimbursement/repayment and final settlement, vendor hire costs and settlements, invoices and PDF, tax configuration, credit notes and amendments, payment allocation and reversals, outstanding balances, trip contribution, full finance browser and tenant-isolation tests. Do not call Phase 5 complete or start Phase 6 until these are implemented and live-verified.
