# Database schema and relationship plan

## Phase 1 tables

`profiles` has a one-to-one relation with `auth.users` and stores the active organization. `organizations` owns `organization_members`, `branches`, `organization_settings`, `organization_invitations`, and `audit_logs`. `(organization_id,user_id)` is the membership key. Active organization points to that pair. RLS permits authorized reads; writes use reviewed SQL functions. Invitation tokens are hashed at rest.

## Phase 2 applied master data

`customers`, `customer_addresses`, `transport_vendors`, `drivers`, `vehicles`, `vehicle_maintenance` and `master_documents` are applied to the development database. Every table has `organization_id`, RLS, audit and update triggers. Cross-record links use `(organization_id,id)` foreign keys. The private `master-documents` bucket requires an authorized metadata row for object access. Document issue/expiry dates are constrained and indexed for alerts.

## Planned phase 2–7 tables

Later specialized master data: separate driver/vehicle document subtypes, tyre and breakdown records if the operational workflow requires them. Phase 2 uses a typed, tenant-scoped `master_documents` table for customer, driver, vehicle and vendor files.

Phase 3 applied operations: `numbering_sequences`, `bookings`, `trips`, `trip_bookings`, `trip_events`, `lorry_receipts`, `lorry_receipt_events`. Cargo allocations and LR snapshots use composite tenant foreign keys. Transactional RPCs control writes and tenant numbering. Planned later: `booking_items`, `trip_stops`, `proof_of_delivery`, `vehicle_locations`.

Finance: `trip_expenses`, `expense_approvals`, `driver_advances`, `driver_settlements`, `vendor_payables`, `vendor_settlements`, `invoices`, `invoice_items`, `credit_notes`, `payments`, `payment_allocations`.

SaaS/system: `roles`, `permissions`, `role_permissions`, `plans`, `subscriptions`, `subscription_events`, `subscription_payments`, `notifications`, `notification_preferences`, `documents`, `numbering_sequences`, `webhook_events`, `feature_flags`.

Each tenant table will have UUID primary key, `organization_id`, timestamps, relevant creator/status fields, checks, indexes, RLS, and composite tenant foreign keys. Financial tables use `numeric(18,2)` and immutable issued records. Numbering uses locked tenant-scoped sequence rows. Assignment uses transactions and exclusion/locking constraints. Location tables use retention and spatial indexes when needed.
