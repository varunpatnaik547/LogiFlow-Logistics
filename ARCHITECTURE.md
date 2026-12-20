# Architecture

Next.js App Router serves UI and server actions. Supabase Auth issues sessions; `@supabase/ssr` handles cookies. Supabase PostgreSQL stores tenant data. RLS is the primary database boundary, with server permission checks and narrowly scoped security-definer transactions for privileged writes. The current UI uses no service-role key.

Phase 2 master records have `organization_id`; child records reference `(organization_id, parent_id)` to prevent cross-tenant links. Active membership and organization status are checked inside database policies/functions. Platform administration will use a separate audited control plane, not unrestricted tenant table access. Driver trip access has row-level assignment rules. Customer access uses an owner-managed customer-account link and narrow role-checked SQL RPCs, with issued-LR and verified-POD read policies tied to that link.

Planned adapters: Razorpay sandbox, MapLibre/Google Maps, GPS ingestion, WhatsApp, email, e-way bill, and external PDF services. All remain disabled until configured; local LR PDF generation is implemented. Realtime channels must use tenant authorization. Background jobs must carry and verify tenant context. Phase 2 private storage uses tenant-prefixed paths, metadata-bound storage RLS and short-lived signed URLs.

The UI uses a navy sidebar, light workspace, and teal actions. Responsive and localization architecture will expand in later phases. No dashboard metric is fabricated.

Phase 3 uses transactional database RPCs for numbering, booking confirmation, trip assignment/state changes, cargo allocation and LR snapshots. Direct writes to operations tables are revoked. Authenticated and concurrency tests verified tenant isolation and the transport workflow.

Phase 4 adds explicit driver-account links, assigned-trip RLS, role-checked driver RPCs, location and issue history, numeric trip expenses, private evidence storage, and POD verification before a trip can advance. The mobile portal has an installable PWA shell and queues idempotent location, issue and receipt-free expense drafts while an already-open page is offline. It does not collect background location. The location view draws reported points locally without sending coordinates to a map provider. Normal-user and mobile browser tests verified driver assignment, revocation, private evidence storage, offline draft retry and POD review on the development project.

Phase 6 reports query tenant-scoped security-invoker finance views and a role-checked scheduled-fleet RPC. CSV exports share the same server authorization and filters and escape spreadsheet formulas. Customer shipment, invoice and payment RPCs page linked records without granting direct table reads. Public tracking links use 256-bit tokens hashed at rest, expiry, revocation, atomic per-link rate limits and minimal anonymous status snapshots; creation and revocation are audited.
