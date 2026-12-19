-- A trip cannot be marked settled before its driver and hired-vendor statements are approved.
create function public.guard_trip_financial_settlement() returns trigger language plpgsql security definer set search_path=pg_catalog,extensions as $$
begin
 if new.status='settled' and old.status is distinct from 'settled' then
  if new.driver_id is not null and not exists(select 1 from public.driver_settlements s where s.organization_id=new.organization_id and s.trip_id=new.id and s.driver_id=new.driver_id and s.status='approved') then raise exception 'Approved driver settlement required'; end if;
  if new.vendor_id is not null and not exists(select 1 from public.vendor_settlements s where s.organization_id=new.organization_id and s.trip_id=new.id and s.vendor_id=new.vendor_id and s.status='approved') then raise exception 'Approved vendor settlement required'; end if;
 end if;
 return new;
end $$;
create trigger trips_financial_settlement_guard before update on public.trips for each row execute function public.guard_trip_financial_settlement();
revoke all on function public.guard_trip_financial_settlement() from public,anon,authenticated;
