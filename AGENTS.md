# Repository guidance

- Keep business records tenant-scoped with `organization_id`, composite tenant foreign keys, RLS, and server authorization.
- Never place the Supabase service role key in browser code. Never disable RLS for convenience.
- Use reviewed, versioned migrations. Do not alter production data without approval and a recovery plan.
- Keep money in PostgreSQL `numeric` or integer paise, and use decimal math in TypeScript.
- Update `PROJECT_STATUS.md` with actual tests and known limitations after each phase.
- Do not claim an operational module is complete until backed by real tenant-isolated records and tests.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
