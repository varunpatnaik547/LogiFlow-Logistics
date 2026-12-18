-- Keep booking lock while removing unused PL/pgSQL variables.
create or replace function public.remove_allocation(p_org uuid,p_allocation uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_allocation public.trip_bookings; v_trip public.trips; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_allocation from public.trip_bookings where organization_id=p_org and id=p_allocation for update;
 if not found or v_allocation.status<>'active' then raise exception 'Allocation unavailable'; end if;
 perform 1 from public.bookings where organization_id=p_org and id=v_allocation.booking_id for update;
 select * into v_trip from public.trips where organization_id=p_org and id=v_allocation.trip_id for update;
 if v_trip.status not in ('vehicle_assigned','loading') then raise exception 'Trip already in progress'; end if;
 if exists(select 1 from public.lorry_receipts where organization_id=p_org and trip_booking_id=p_allocation and status='issued') then raise exception 'LR must be resolved first'; end if;
 update public.trip_bookings set status='cancelled' where id=p_allocation;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'booking.deallocated','trip_booking',p_allocation);
 end $$;
