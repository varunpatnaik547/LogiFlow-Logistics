# Phase 8 integration foundation

Phase 8 is in progress. Phase 7 remains open; Vercel checkout stays disabled. No external notification, GPS, map or e-way provider is enabled. The development database has tenant-scoped in-app notifications, preferences and a private outbox for trip status events. The outbox processes immediately on new events and retries due jobs every minute through `pg_cron`.

## Implementation order

1. Maintain tenant-scoped in-app notifications and user preferences. Delivery uses an idempotent private queue. Real driver transitions, normal-session isolation, preference suppression, transient failure handling, scheduled retry and duplicate suppression have been tested on the confirmed development database.
2. Maintain the local schematic view for existing driver-reported trip points, with a paginated history and freshness indicator. Coordinates are requested only for authorized trips and are not sent to a third party. An optional mapping adapter requires separate provider and usage-term approval.
3. The disabled provider-independent GPS foundation stores tenant-scoped device-to-vehicle mappings, accepted synthetic events and ingestion attempts. The private database function validates coordinates and timestamps, deduplicates event keys and records replay conflicts. It has no HTTP route and is not callable by authenticated or anonymous users. A future provider adapter requires explicit provider approval, request authentication, secret storage outside the mounted project and dedicated verification before any enablement. Do not claim continuous tracking from the browser PWA.
4. Add email, WhatsApp Business and push adapters behind separate disabled flags. Queue only approved message templates, respect notification preferences, avoid customer contact data in logs, and record delivery outcomes for retry and audit.
5. Add an e-way bill adapter only after a provider and legal workflow are approved. Keep business records and provider references scoped to the organization; validate that the user has the role required for issuance or cancellation.

## Security and verification gates

Every integration record needs `organization_id`, composite tenant foreign keys where it references business records, RLS and server authorization. Incoming provider calls must be authenticated and replay-safe. Outgoing calls need bounded timeouts and an idempotency key where supported. Secrets belong in server-only environment variables outside the mounted project and never in browser bundles or Git.

Before enabling any adapter, test positive and negative authenticated APIs, two-organization isolation, provider failure and retry behavior, and the relevant browser workflow. Keep external messaging disabled until its recipient, template and delivery policy are explicitly approved. Record actual test results and known limits in `PROJECT_STATUS.md`.
