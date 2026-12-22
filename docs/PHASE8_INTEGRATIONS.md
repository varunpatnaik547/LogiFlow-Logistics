# Phase 8 integration foundation

Phase 8 is in progress. Phase 7 remains open; Vercel checkout stays disabled. No external notification, GPS, map or e-way provider is enabled. The first development migration adds tenant-scoped in-app notification records and preferences for trip status events.

## Implementation order

1. Add tenant-scoped in-app notifications and user preferences. Deliver from database events through an idempotent queue. Test recipient authorization, cross-tenant isolation, retries and duplicate suppression with normal authenticated sessions.
2. Add a map view for existing driver-reported trip points, then an optional mapping adapter after the provider and usage terms are approved. Coordinates must be requested only for authorized trips and must not be sent to a third party by default.
3. Add GPS provider ingestion behind a disabled flag. Require an authenticated provider request, map the provider vehicle to one tenant, validate coordinates and timestamps, deduplicate observations, and store raw provider identifiers separately from customer-facing tracking. Do not claim continuous tracking from the browser PWA.
4. Add email, WhatsApp Business and push adapters behind separate disabled flags. Queue only approved message templates, respect notification preferences, avoid customer contact data in logs, and record delivery outcomes for retry and audit.
5. Add an e-way bill adapter only after a provider and legal workflow are approved. Keep business records and provider references scoped to the organization; validate that the user has the role required for issuance or cancellation.

## Security and verification gates

Every integration record needs `organization_id`, composite tenant foreign keys where it references business records, RLS and server authorization. Incoming provider calls must be authenticated and replay-safe. Outgoing calls need bounded timeouts and an idempotency key where supported. Secrets belong in server-only environment variables outside the mounted project and never in browser bundles or Git.

Before enabling any adapter, test positive and negative authenticated APIs, two-organization isolation, provider failure and retry behavior, and the relevant browser workflow. Keep external messaging disabled until its recipient, template and delivery policy are explicitly approved. Record actual test results and known limits in `PROJECT_STATUS.md`.
