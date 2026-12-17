# Project status

Current phase: **Phase 1 integration and verification. Phase 2 has not begun.** The user confirmed the configured Supabase project is disposable development. Supabase CLI labels its sole main branch “production” by platform convention; the user-confirmed project was created for this work and had zero public tables before migrations.

## Implemented and applied

- Next.js App Router, Supabase Auth, email verification callback, password reset form, organization onboarding/switching, owner invitations, permission matrix and tenant-aware RLS.
- `202612170001_foundation.sql`: applied to the confirmed development project.
- `202612170002_membership_visibility.sql`: applied; lets non-owner users read their own active membership.
- `202612170003_authenticated_reads.sql`: applied after live tests found authenticated users lacked table SELECT privileges. It grants SELECT only; direct table writes remain denied.
- The forgot-password page now reports Supabase email rate limiting accurately. Registration and reset error pages show their error state. Basic response security headers are configured.

## Verification actually run

- All three migration files parsed with PostgreSQL SQL parser `pglast` 7.25. Supabase CLI dry run showed only expected migrations before each push; final dry run reported remote up to date.
- Read-only database inventory: all seven foundation tables, eight functions, seven triggers, three named indexes and seven RLS policies present; RLS enabled on all seven tables; authenticated SELECT grants present; no authenticated INSERT/UPDATE/DELETE grants.
- Auth API: two disposable test accounts registered; confirmation emails arrived; links verified accounts; password sign-in confirmed both identities; logout invalidated a session.
- Direct REST/RPC: two independent organizations created; both users can read their own organization; cross-tenant reads across organizations, members, settings, branches, invitations and audit logs returned no rows; cross-tenant create/update/delete attempts denied; cross-tenant switch and invite RPCs denied; anonymous organization creation denied.
- Invitation: matching verified account accepted; invalid token and replay denied; mismatched email denied. Booking executive cannot invite/elevate role or directly update membership/profile. Authorized switching between two organizations succeeded.
- Suspended membership: organization read, own suspended membership read and switching denied. Test membership restored to active afterward.
- Browser: anonymous protected-route redirect, login, dashboard, logout, organization switching, booking-executive team-page denial, and organization onboarding passed.
- TypeScript, scoped ESLint, Vitest (1 test), and a clean production build passed after the auth feedback and security-header changes.
- Local HTTP header check: `nosniff`, frame denial, `no-referrer`, and restrictive Permissions-Policy present; `X-Powered-By` absent. Browser auth/switch suite passed again after the header change.
- Supabase Auth password-reset email request returned `over_email_send_rate_limit` after the two signup emails; the browser forgot-password page correctly showed the retry message.

## Pending and limitations

- **Phase 1 is not complete.** Full password reset and app callback email verification remain untested because the hosted built-in mailer permits two messages per hour. Browser scripts are prepared to run both flows in the next email window.
- The initial two accounts were confirmed through Supabase verification links, then signed in through the API. The app's `/auth/callback` exchange still needs its browser test.
- No production resources, external paid integrations or service-role key were used. `.env.local` holds only public values and is ignored by Git; this mounted filesystem does not preserve restrictive Unix mode bits. Test passwords and browser recovery state are in mode-0600 `/tmp` files, outside Git.
- Phase 2–9 operational modules, storage policies, rate limiting beyond Supabase defaults, and platform administration remain out of scope. No operational module is claimed complete.

## Next

After the hosted email limit clears, run the prepared browser registration confirmation and password-reset tests, rerun verification and build, then mark Phase 1 complete only if both flows pass. Keep Phase 2 on hold.
