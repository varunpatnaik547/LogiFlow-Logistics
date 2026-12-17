-- PostgREST requires table privileges before RLS can evaluate tenant policies.
-- Grant SELECT only. All tenant writes remain restricted to audited RPC functions.
grant select on public.profiles,
  public.organizations,
  public.organization_members,
  public.branches,
  public.organization_settings,
  public.organization_invitations,
  public.audit_logs
  to authenticated;
