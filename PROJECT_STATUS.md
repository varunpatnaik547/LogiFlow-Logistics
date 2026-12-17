# Project status

Current phase: **1, integration and verification in progress. Phase 1 is not complete.** Do not begin Phase 2 until live authentication and database tenant isolation pass.

## Implemented

Next.js app shell; email/password registration and login; email verification callback; password reset; logout; organization onboarding and switching; owner invitation flow; basic team/settings/dashboard views; centralized permission matrix; foundation SQL migration; CI configuration. Phase 1 review added an access-denied page, an own-membership RLS correction, pre-existing Auth user profile backfill, and a read-only schema inventory query.

## Database migrations

- `202612170001_foundation.sql`: initial schema, functions, triggers and policies; **not applied**.
- `202612170002_membership_visibility.sql`: self-membership visibility and profile backfill; **not applied**.

Manual SQL review found that the original member SELECT policy blocked non-owners from reading their own membership, breaking server authorization. The correction is in migration 002. Both migration files parsed successfully with pglast 7.25 (47 and 3 statements). They have not been executed against PostgreSQL. The user confirmed the configured remote is disposable development. A pinned Supabase CLI 3.7.0 is installed, but `supabase projects list` reports that a human CLI login is required; no migration credential is present.

## Checks actually run

- Development Supabase Auth settings: HTTP 200 with the configured publishable key.
- Development Supabase REST `organizations` query: HTTP 404 `PGRST205` (table absent).
- TypeScript: passed.
- Scoped ESLint (`src`, `tests`, `eslint.config.mjs`): passed.
- Vitest: 1 test passed.
- Next.js production build with `.env.local`: passed.
- Live registration, verification, login, logout, reset, invitation, organization switching, direct API authorization, two-tenant RLS, and schema inventory: **not run**.
- Supabase CLI 3.7.0: installed and local config initialized; remote project listing blocked by missing human login.
- pglast 7.25: both SQL files parsed successfully (47 and 3 statements).

## Configuration and security

`.env.local` contains only the Supabase URL, publishable key, and localhost app URL copied from the user's example; it is Git-ignored. `.env.example` now has placeholders. This mounted filesystem reports permissive Unix mode bits even when the file is created with mode 0600, so do not place service-role, database, or paid integration secrets in this workspace. Supabase email confirmation and redirect allowlists still need checking. No production resource or paid integration was used.

## Known limitations

No database migration has been applied. There are no integration identities or test organizations yet. The invitation token is manually shared and appears in a URL. Rate limiting, secure private storage, production monitoring and all operational modules are future work. The permission matrix has one unit test but no live enforcement test.

## Next verification steps

1. The configured Supabase project is confirmed by the user as disposable development. Complete `supabase login` in the user terminal; no access token or database password should be pasted into chat or stored in `.env.local`.
2. After CLI login, list projects, verify the expected project ref, run `supabase db push --dry-run --remote`, then apply both migrations in order and run the schema inventory query against that same project.
3. Use disposable verified test accounts and two organizations to run registration, reset, invitation, organization switching and direct REST/RPC cross-tenant tests.
4. Fix any live findings, rerun all checks, update this status, and commit verification results before declaring Phase 1 complete.
