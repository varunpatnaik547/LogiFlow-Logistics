# Repository guidance

- Keep business records tenant-scoped with `organization_id`, composite tenant foreign keys, RLS, and server authorization.
- Never place the Supabase service role key in browser code. Never disable RLS for convenience.
- Use reviewed, versioned migrations. Do not alter production data without approval and a recovery plan.
- Keep money in PostgreSQL `numeric` or integer paise, and use decimal math in TypeScript.
- Update `PROJECT_STATUS.md` with actual tests and known limitations after each phase.
- Do not claim an operational module is complete until backed by real tenant-isolated records and tests.
