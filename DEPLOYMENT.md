# Development Supabase setup and deployment

Use separate Supabase projects for development, preview and production. This repository currently has no production deployment.

## Development connection

1. In the Supabase dashboard, confirm the project name and environment are for disposable development use. Record the project ref locally; do not paste secret keys into chat or Git.
2. From **Project Settings → API**, copy the Project URL and publishable key to `.env.local` as `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Set `NEXT_PUBLIC_APP_URL=http://localhost:3000`. These three are the only required Phase 1 variables. No service-role key is needed.
3. In **Authentication → URL Configuration**, set Site URL to `http://localhost:3000` and allow the development callback (`http://localhost:3000/auth/callback`) and password reset return URL. Enable email confirmation and use a development mail delivery method you control.
4. Keep `.env.local` out of Git. This filesystem does not preserve restrictive Unix mode bits; store server secrets elsewhere. Optional integration variables remain blank.
5. The project owner has confirmed the configured target is disposable development. The pinned CLI is `./node_modules/.bin/supabase`. Run `./node_modules/.bin/supabase login` yourself in a terminal; the CLI stores your token locally. Do not paste it into chat or `.env.local`. Once logged in, verify `supabase projects list` includes the expected project ref from your dashboard, link that ref, and run a remote migration dry run. Then apply `supabase/migrations/202612170001_foundation.sql` then `202612170002_membership_visibility.sql` and `202612170003_authenticated_reads.sql` with the Supabase CLI (`supabase db push --dry-run --remote` followed by `supabase db push --remote` after linking only the verified development project) or the development project's SQL editor. Do not apply either migration to production.
6. Run `scripts/verify-foundation.sql` through a PostgreSQL connection with read-only intent. Check table/function/trigger/index/policy inventory and run two-identity RLS tests before marking Phase 1 complete.

For later deployment, set each environment's variables separately, run CI, back up before reviewed production migrations, and configure HTTPS, monitoring and recovery.
