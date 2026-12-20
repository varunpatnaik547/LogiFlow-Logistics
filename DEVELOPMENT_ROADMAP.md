# Development roadmap

- Phase 0: inspect workspace; plan schema, architecture, security and environment. Done.
- Phase 1: Next.js, Supabase Auth, verified registration, organization creation/switching, member invitations, RLS, permissions, basic layout. Complete on the confirmed development project; live Auth, browser flows, and two-tenant database isolation verified.
- Phase 2: customer, fleet, driver, vendor and branch CRUD; private document storage. Complete on the confirmed development project. Authenticated CRUD, role rules, two-tenant direct API/storage isolation, browser flows, CSV and document expiry checks passed; limits are in PROJECT_STATUS.md.
- Phase 3: booking allocation, transactional assignment, trip state machine, LR numbering/PDF. Complete on the confirmed development project; authenticated workflow, concurrency, direct PDF and tenant isolation tests passed.
- Phase 4: mobile driver portal, location updates, expenses, POD. Complete on the confirmed development project; 48 normal-user integration and 12 mobile browser assertions passed. Known limits are in PROJECT_STATUS.md.
- Phase 5: approvals, settlements, invoices, payments, trip contribution. Complete on the confirmed development project; results and limits are in PROJECT_STATUS.md.
- Phase 6: reports, exports, customer portal. Complete on the confirmed development project; three-account authenticated, browser and tenant-isolation tests passed.
- Phase 7: plans, entitlements, Razorpay sandbox, platform control plane. In progress: trial catalog, subscription records, owner usage page and isolated entitlement reads are implemented; payment activation, enforcement and platform control plane remain.
- Phase 8: approved mapping, GPS, notification and e-way integrations.
- Phase 9: security tests, accessibility, performance, backups and deployment.

Each phase requires reviewed migrations, actual tests, documentation and a scoped commit. MVP completion follows the end-to-end workflow in the original requirements.
