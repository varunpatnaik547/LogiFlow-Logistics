-- Storage policy needs a narrowly scoped definer lookup because customers cannot read POD metadata directly.
create function public.customer_can_read_verified_pod_path(p_path text) returns boolean
 language sql stable security definer set search_path=pg_catalog,extensions as $$
 select exists(
  select 1 from public.proof_of_delivery p
  join public.trip_bookings a on a.organization_id=p.organization_id and a.id=p.trip_booking_id and a.status='active'
  join public.bookings b on b.organization_id=a.organization_id and b.id=a.booking_id
  join public.customer_account_links l on l.organization_id=b.organization_id and l.customer_id=b.customer_id and l.user_id=auth.uid()
  where p.image_path=p_path and p.status='verified'
  and public.has_org_role(p.organization_id,array['customer']::public.member_role[])
 ) $$;
revoke all on function public.customer_can_read_verified_pod_path(text) from public,anon;
grant execute on function public.customer_can_read_verified_pod_path(text) to authenticated;
drop policy customer_verified_pod_storage_read on storage.objects;
create policy customer_verified_pod_storage_read on storage.objects for select to authenticated
 using(bucket_id='driver-evidence' and public.customer_can_read_verified_pod_path(name));
