begin;
do $$
declare v_trip public.trips; v_event uuid; v_expected integer; v_actual integer;
begin
 select t.* into v_trip from public.trips t
 where exists(select 1 from public.organization_members m
  left join public.notification_preferences p on p.organization_id=m.organization_id and p.user_id=m.user_id and p.kind='trip_status'
  where m.organization_id=t.organization_id and m.status='active'
   and m.role in ('owner','operations_manager','booking_executive') and m.user_id<>t.created_by and coalesce(p.enabled,true))
 limit 1;
 if v_trip.id is null then raise exception 'Trip and recipient fixture required'; end if;
 select count(*) into v_expected from public.organization_members m
 left join public.notification_preferences p on p.organization_id=m.organization_id and p.user_id=m.user_id and p.kind='trip_status'
 where m.organization_id=v_trip.organization_id and m.status='active'
  and m.role in ('owner','operations_manager','booking_executive') and m.user_id<>v_trip.created_by and coalesce(p.enabled,true);
 insert into public.trip_events(organization_id,trip_id,from_status,to_status,actor_id)
 values(v_trip.organization_id,v_trip.id,'scheduled','dispatched',v_trip.created_by) returning id into v_event;
 select count(*) into v_actual from public.notifications where organization_id=v_trip.organization_id and source_event_id=v_event;
 if v_actual<>v_expected then raise exception 'Expected % notifications, got %',v_expected,v_actual; end if;
 if exists(select 1 from public.notifications where source_event_id=v_event and organization_id<>v_trip.organization_id) then raise exception 'Cross-tenant notification'; end if;
 raise notice 'PASS notification trigger created % tenant-scoped recipient records',v_actual;
end $$;
rollback;
