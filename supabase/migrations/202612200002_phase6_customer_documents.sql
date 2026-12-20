-- Customer document access is bound to the active customer link and issued/verified state.
create function public.customer_can_download_lr(p_org uuid,p_lr uuid) returns boolean
 language sql stable security definer set search_path=pg_catalog,extensions as $$
 select public.has_org_role(p_org,array['customer']::public.member_role[]) and exists(
  select 1 from public.customer_account_links l
  join public.bookings b on b.organization_id=l.organization_id and b.customer_id=l.customer_id
  join public.trip_bookings a on a.organization_id=b.organization_id and a.booking_id=b.id and a.status='active'
  join public.lorry_receipts lr on lr.organization_id=a.organization_id and lr.trip_booking_id=a.id and lr.status='issued'
  where l.organization_id=p_org and l.user_id=auth.uid() and lr.id=p_lr
 ) $$;
create policy lorry_receipts_customer_select on public.lorry_receipts for select to authenticated
 using(public.customer_can_download_lr(organization_id,id));

create function public.customer_verified_pod_path(p_org uuid,p_pod uuid) returns text
 language sql stable security definer set search_path=pg_catalog,extensions as $$
 select p.image_path from public.customer_account_links l
 join public.bookings b on b.organization_id=l.organization_id and b.customer_id=l.customer_id
 join public.trip_bookings a on a.organization_id=b.organization_id and a.booking_id=b.id and a.status='active'
 join public.proof_of_delivery p on p.organization_id=a.organization_id and p.trip_booking_id=a.id and p.status='verified'
 where l.organization_id=p_org and l.user_id=auth.uid() and p.id=p_pod
 and public.has_org_role(p_org,array['customer']::public.member_role[])
 limit 1 $$;

create policy customer_verified_pod_storage_read on storage.objects for select to authenticated
 using(bucket_id='driver-evidence' and exists(
  select 1 from public.proof_of_delivery p where p.image_path=name and p.status='verified'
  and public.customer_verified_pod_path(p.organization_id,p.id)=name
 ));
revoke all on function public.customer_can_download_lr(uuid,uuid),public.customer_verified_pod_path(uuid,uuid) from public,anon;
grant execute on function public.customer_can_download_lr(uuid,uuid),public.customer_verified_pod_path(uuid,uuid) to authenticated;
