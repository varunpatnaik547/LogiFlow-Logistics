# API and server actions

The Phase 1 UI uses server actions in `src/app/actions.ts` for sign-up, sign-in, sign-out, password reset, organization creation, organization switching, and invitation creation. The owner invitation action returns a one-time link in form state without putting its token in the owner URL. `src/app/invite/submit.ts` accepts invitations. `GET /auth/callback` exchanges the Supabase PKCE code and redirects to a local safe path.

Database RPCs: `create_organization(name,phone,city,state) -> uuid`, `switch_organization(organization_id)`, `invite_member(organization_id,email,role) -> one-time token`, `accept_invitation(token) -> organization_id`. All require Supabase authenticated role and perform their own authorization. Client-supplied organization and role values are never trusted without these checks.
