# Project status

**Current phase:** Phases 1, 2 and 3 complete on the user-confirmed disposable development Supabase project. Phase 4 is in progress and is not yet verified; this is not the full transport-management MVP.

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

**Deployment:** Phase 3 is committed locally. No Vercel deployment or customer production database work. **External paid integrations:** Disabled. **Next:** Await separate authorization for Phase 4.

## Phase 4 driver operations — in progress (not complete)

Applied `202612180008_phase4_driver_operations.sql` through `202612180010_phase4_idempotency_and_pod_quantity.sql` to the same confirmed disposable development project after syntax parsing and remote dry runs. They add explicit driver-account links, assigned-trip read policies, narrow driver RPCs for status/location/issue/expense/POD, numeric expense amounts, private driver evidence storage, manager POD review and a verified-POD gate before `pod_verified`. The UI has manager link/review screens, a mobile driver portal, explicit manual or permission-based location reporting, an actual-point trail, receipt and POD upload forms, an installable PWA shell, and an idempotent offline draft queue for non-file submissions. No background GPS collection is enabled. Expense approval and settlement remain Phase 5.

**Checks actually run:** PostgreSQL syntax parsing passed for all three migrations; each was dry-run against project `jltdttjagbyuskofmsfq` before applying. The final remote dry run reported all three migrations applied and no pending migrations. Read-only `scripts/verify-phase4.sql` found all four new tables and required functions, RLS on all four, four Phase 4 read policies, four storage policies, seven composite tenant foreign keys, zero direct authenticated writes and a private bucket. Final TypeScript, full ESLint (zero errors, one existing `postcss.config.mjs` warning), six Vitest tests and the Next.js production build passed. Anonymous production-build checks returned HTTP 307 for driver/evidence pages, HTTP 401 for the submission API, and HTTP 200 for the PWA manifest and offline shell. Both test scripts passed JavaScript syntax checks. The hosted security advisor showed only intentionally exposed authenticated RPCs and the existing disabled leaked-password protection setting. Remote SQL lint initially found an unused variable in `link_driver_user`, corrected by the second migration; the final lint rerun found no `public` function issues. The older `extensions.apply_pg_net_grants` lint error persists.

**Live verification pending:** The mode-0600 Phase 4 test file exists, but **both accounts** returned Supabase `invalid_credentials` before any integration fixtures were created. The file still has its original timestamp; updated rotated passwords are needed locally. The user has been asked to update it locally with the rotated passwords, without sharing them in chat. `scripts/phase4-integration.mjs` and `scripts/phase4-browser.mjs` are prepared but have not passed yet. Do not declare Phase 4 complete until normal-user driver assignment, role and cross-tenant isolation, private storage, POD review, offline/browser workflow, and final quality gates pass.

**Phase 4 limits while in progress:** Expense approval/advances/settlements remain Phase 5. Offline drafts work in an already-open page; the service worker serves a generic offline shell and does not perform background sync or GPS tracking. The location trail uses actual reported coordinates in a local schematic view, without a geographic basemap or external map provider. Automatic location retention/purge is not yet scheduled. Evidence upload and its metadata RPC are separate services; the server attempts storage cleanup if the database step fails, and an interrupted network request can leave an orphan object for later cleanup. Hindi labels are present in the quick-action translation dictionary; full portal localization is unfinished. These limits must be reviewed before production use.
