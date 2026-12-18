# LogiFlow

Multi-tenant transport management SaaS for Indian logistics teams. This repository contains **verified Phase 1 foundation and Phase 2 master data/private documents**. Phase 3 transport operations are in progress and not yet verified end to end. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for exact scope.

## Local setup

1. Install Node 24 and pnpm 11.25.0.
2. Create a Supabase project with email confirmation enabled. Review and apply the versioned migrations in `supabase/migrations/` in order to a confirmed development project using the Supabase CLI.
3. Copy `.env.example` to `.env.local` and set the three required public variables. Never commit secrets.
4. Run `pnpm install`, `pnpm dev`, then open `http://localhost:3000`.
5. Register, verify email, create an organization, and invite a colleague. The owner must share the generated invitation link through an approved channel.

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` before changes. Phase 2 live test scripts are in `scripts/`; they require disposable verified test users and a confirmed development project. No production migration or deployment is included.
