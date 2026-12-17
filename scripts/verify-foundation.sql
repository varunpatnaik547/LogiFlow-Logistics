-- Read-only Phase 1 database inventory. Run with psql -X -v ON_ERROR_STOP=1 -f scripts/verify-foundation.sql.
-- A missing object raises an error. This script changes no data.
do $$
declare
  missing text;
begin
  select string_agg(name, ', ') into missing from (
    select name from unnest(array['profiles','organizations','organization_members','branches','organization_settings','organization_invitations','audit_logs']) name
    where to_regclass('public.' || name) is null
  ) x;
  if missing is not null then raise exception 'Missing tables: %', missing; end if;

  select string_agg(name, ', ') into missing from (
    select name from unnest(array['touch_updated_at','new_user_profile','is_member','has_org_role','create_organization','switch_organization','invite_member','accept_invitation']) name
    where not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=name)
  ) x;
  if missing is not null then raise exception 'Missing functions: %', missing; end if;

  select string_agg(name, ', ') into missing from (
    select name from unnest(array['profiles_touch','organizations_touch','members_touch','branches_touch','settings_touch','invitations_touch','on_auth_user_created']) name
    where not exists (select 1 from pg_trigger where tgname=name and not tgisinternal)
  ) x;
  if missing is not null then raise exception 'Missing triggers: %', missing; end if;

  select string_agg(name, ', ') into missing from (
    select name from unnest(array['organization_members_user_idx','invitations_org_idx','audit_logs_org_created_idx']) name
    where to_regclass('public.' || name) is null
  ) x;
  if missing is not null then raise exception 'Missing indexes: %', missing; end if;

  select string_agg(name, ', ') into missing from (
    select name from unnest(array['profiles','organizations','organization_members','branches','organization_settings','organization_invitations','audit_logs']) name
    where not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=name and c.relrowsecurity)
  ) x;
  if missing is not null then raise exception 'RLS disabled: %', missing; end if;

  select string_agg(name, ', ') into missing from (
    select name from unnest(array['profiles_select','organizations_select','members_select','branches_select','settings_select','invitations_select','audit_select']) name
    where not exists (select 1 from pg_policies where schemaname='public' and policyname=name)
  ) x;
  if missing is not null then raise exception 'Missing policies: %', missing; end if;
  raise notice 'Phase 1 tables, functions, triggers, indexes and RLS policies are present';
end $$;
