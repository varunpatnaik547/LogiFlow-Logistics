# LogiFlow

Multi-tenant transport management SaaS for Indian logistics teams. This repository currently contains **verified Phase 1 foundation**, not a complete TMS. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for exact scope.

## Local setup

1. Install Node 24 and pnpm 11.25.0.
2. Create a Supabase project with email confirmation enabled. Apply `supabase/migrations/202612170001_foundation.sql` in a development environment using the Supabase CLI or reviewed SQL editor.
3. Copy `.env.example` to `.env.local` and set the three required public variables. Never commit secrets.
4. Run `pnpm install`, `pnpm dev`, then open `http://localhost:3000`.
5. Register, verify email, create an organization, and invite a colleague. The owner must share the generated invitation link through an approved channel.

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` before changes. No production migration or deployment is included.
