-- Phase 1 correction: each active user must be able to read their own membership.
-- Keep owner visibility for team management. No tenant write policies are added.
drop policy if exists members_select on public.organization_members;
create policy members_select on public.organization_members
  for select to authenticated
  using (
    (user_id = (select auth.uid()) and public.is_member(organization_id))
    or public.has_org_role(organization_id, array['owner']::public.member_role[])
  );

-- If Auth existed before the foundation migration, make those verified identities usable.
insert into public.profiles (id, email)
select u.id, u.email from auth.users u
where u.email is not null
on conflict (id) do nothing;
