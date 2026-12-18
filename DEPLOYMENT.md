# Development Supabase setup and deployment

Use separate Supabase projects for development, preview and production. This repository currently has no production deployment.

## Development connection

1. In the Supabase dashboard, confirm the project name and environment are for disposable development use. Record the project ref locally; do not paste secret keys into chat or Git.
2. From **Project Settings → API**, copy the Project URL and publishable key to `.env.local` as `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Set `NEXT_PUBLIC_APP_URL=http://localhost:3000`. These three are the only required Phase 1 variables. No service-role key is needed.
3. In **Authentication → URL Configuration**, set Site URL to `http://localhost:3000` and allow the development callback (`http://localhost:3000/auth/callback`) and password reset return URL. Enable email confirmation and use a development mail delivery method you control.
4. Keep `.env.local` out of Git. This filesystem does not preserve restrictive Unix mode bits; store server secrets elsewhere. Optional integration variables remain blank.
5. The project owner has confirmed the configured target is disposable development. The pinned CLI is `./node_modules/.bin/supabase`. Run `./node_modules/.bin/supabase login` yourself in a terminal; the CLI stores your token locally. Do not paste it into chat or `.env.local`. Once logged in, verify `supabase projects list` includes the expected project ref from your dashboard, link that ref, and run a remote migration dry run. Apply all reviewed migrations in `supabase/migrations/` in version order with `supabase db push --remote --dry-run --yes` then `supabase db push --remote --yes`. The current development project has all Phase 1 and 2 migrations. Do not apply them to a customer production project without an approval and recovery plan.
6. Run `scripts/verify-foundation.sql` and `scripts/verify-phase2.sql` read-only against the development project. Check table/function/trigger/index/policy inventory and run two-identity RLS and storage tests before marking a phase complete.

For later deployment, set each environment's variables separately, run CI, back up before reviewed production migrations, and configure HTTPS, monitoring and recovery.
