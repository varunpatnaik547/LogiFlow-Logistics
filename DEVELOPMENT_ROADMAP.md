# Development roadmap

- Phase 0: inspect workspace; plan schema, architecture, security and environment. Done.
- Phase 1: Next.js, Supabase Auth, verified registration, organization creation/switching, member invitations, RLS, permissions, basic layout. Complete on the confirmed development project; live Auth, browser flows, and two-tenant database isolation verified.
- Phase 2: customer, fleet, driver, vendor and branch CRUD; private document storage. Complete on the confirmed development project. Authenticated CRUD, role rules, two-tenant direct API/storage isolation, browser flows, CSV and document expiry checks passed; limits are in PROJECT_STATUS.md.
- Phase 3: booking allocation, transactional assignment, trip state machine, LR numbering/PDF. In progress: schema/RPCs and initial pages are applied on development; authenticated workflow, concurrency and direct PDF tests remain.
- Phase 4: mobile driver portal, location updates, expenses, POD.
- Phase 5: approvals, settlements, invoices, payments, trip contribution.
- Phase 6: reports, exports, customer portal.
- Phase 7: plans, entitlements, Razorpay sandbox, platform control plane.
- Phase 8: approved mapping, GPS, notification and e-way integrations.
- Phase 9: security tests, accessibility, performance, backups and deployment.

Each phase requires reviewed migrations, actual tests, documentation and a scoped commit. MVP completion follows the end-to-end workflow in the original requirements.
