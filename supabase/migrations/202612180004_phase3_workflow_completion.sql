-- Phase 3 workflow follow-up. Preserve cancelled allocations and issued LR history.
alter table public.trip_bookings add column status text not null default 'active' check(status in ('active','cancelled'));
alter table public.trip_bookings drop constraint trip_bookings_organization_id_trip_id_booking_id_key;
create unique index trip_bookings_active_unique on public.trip_bookings(organization_id,trip_id,booking_id) where status='active';
create table public.booking_events (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, booking_id uuid not null,
 action text not null, from_status text, to_status text, details jsonb not null default '{}'::jsonb,
 actor_id uuid not null references auth.users(id), created_at timestamptz not null default now(),
 foreign key(organization_id,booking_id) references public.bookings(organization_id,id) on delete restrict
);
create index booking_events_timeline_idx on public.booking_events(organization_id,booking_id,created_at,id);
alter table public.booking_events enable row level security;
revoke all on public.booking_events from public,anon,authenticated;
create policy booking_events_select on public.booking_events for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
grant select on public.booking_events to authenticated;
create or replace function public.record_booking_event() returns trigger language plpgsql security definer set search_path=pg_catalog,extensions as $$
 begin
 if tg_op='INSERT' then
 insert into public.booking_events(organization_id,booking_id,action,to_status,actor_id) values(new.organization_id,new.id,'created',new.status,auth.uid());
 elsif old.status is distinct from new.status then
 insert into public.booking_events(organization_id,booking_id,action,from_status,to_status,actor_id) values(new.organization_id,new.id,'status_changed',old.status,new.status,auth.uid());
 end if;
 return new; end $$;
create trigger bookings_history after insert or update on public.bookings for each row execute function public.record_booking_event();
create table public.trip_stops (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, trip_id uuid not null,
 position integer not null check(position>0), name text not null check(length(trim(name)) between 2 and 160),
 planned_at timestamptz, arrived_at timestamptz, departed_at timestamptz,
 status text not null default 'planned' check(status in ('planned','arrived','departed')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,trip_id,position),
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 check(departed_at is null or arrived_at is not null),
 check(departed_at is null or departed_at>=arrived_at)
);
create index trip_stops_timeline_idx on public.trip_stops(organization_id,trip_id,position);
create trigger trip_stops_touch before update on public.trip_stops for each row execute function public.touch_updated_at();
alter table public.trip_stops enable row level security;
revoke all on public.trip_stops from public,anon,authenticated;
create policy trip_stops_select on public.trip_stops for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
grant select on public.trip_stops to authenticated;
alter table public.lorry_receipts add column version integer not null default 1 check(version>0);
create or replace function public.refresh_booking_status(p_org uuid,p_booking uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_booking public.bookings; v_allocated numeric; v_delivered numeric; v_in_motion boolean; v_status text; begin
 select * into v_booking from public.bookings where organization_id=p_org and id=p_booking for update;
 if not found or v_booking.status in ('draft','cancelled') then return; end if;
 select coalesce(sum(a.quantity),0),coalesce(sum(a.quantity) filter (where t.status in ('delivered','pod_verified','settled','closed')),0),
 coalesce(bool_or(t.status in ('dispatched','in_transit','arrived','unloading')),false)
 into v_allocated,v_delivered,v_in_motion from public.trip_bookings a join public.trips t on t.organization_id=a.organization_id and t.id=a.trip_id
 where a.organization_id=p_org and a.booking_id=p_booking and a.status='active';
 v_status:=case when v_allocated=0 then 'confirmed'
 when v_delivered=v_booking.quantity then 'delivered'
 when v_delivered>0 then 'partially_delivered'
 when v_in_motion then 'in_transit'
 when v_allocated=v_booking.quantity then 'assigned'
 else 'partially_assigned' end;
 if v_status<>v_booking.status then update public.bookings set status=v_status where id=p_booking; end if;
 end $$;
revoke all on function public.refresh_booking_status(uuid,uuid) from public,anon,authenticated;
create or replace function public.refresh_booking_from_allocation() returns trigger language plpgsql security definer set search_path=pg_catalog,extensions as $$
 begin perform public.refresh_booking_status(new.organization_id,new.booking_id); return new; end $$;
create trigger trip_bookings_refresh after insert or update of status on public.trip_bookings for each row execute function public.refresh_booking_from_allocation();
create or replace function public.refresh_bookings_from_trip_event() returns trigger language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_booking uuid; begin
 for v_booking in select distinct booking_id from public.trip_bookings where organization_id=new.organization_id and trip_id=new.trip_id and status='active' loop
 perform public.refresh_booking_status(new.organization_id,v_booking);
 end loop;
 return new; end $$;
create trigger trip_events_refresh_bookings after insert on public.trip_events for each row execute function public.refresh_bookings_from_trip_event();
create or replace function public.duplicate_booking(p_org uuid,p_booking uuid) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_source public.bookings; v_new uuid; begin
 if not public.has_org_role(p_org,array['owner','operations_manager','booking_executive']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_source from public.bookings where organization_id=p_org and id=p_booking;
 if not found then raise exception 'Booking unavailable'; end if;
 v_new:=public.create_booking(p_org,v_source.customer_id,to_jsonb(v_source));
 insert into public.booking_events(organization_id,booking_id,action,details,actor_id) values(p_org,v_new,'duplicated',jsonb_build_object('source_booking_id',p_booking),auth.uid());
 return v_new; end $$;
create or replace function public.cancel_booking(p_org uuid,p_booking uuid,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_booking public.bookings; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(p_reason))<5 then raise exception 'Reason required'; end if;
 select * into v_booking from public.bookings where organization_id=p_org and id=p_booking for update;
 if not found or v_booking.status in ('cancelled','in_transit','partially_delivered','delivered') then raise exception 'Booking cannot be cancelled'; end if;
 if exists(select 1 from public.trip_bookings where organization_id=p_org and booking_id=p_booking and status='active') then raise exception 'Release active allocations first'; end if;
 update public.bookings set status='cancelled' where id=p_booking;
 insert into public.booking_events(organization_id,booking_id,action,details,actor_id) values(p_org,p_booking,'cancelled',jsonb_build_object('reason',p_reason),auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'booking.cancelled','booking',p_booking);
 end $$;
create or replace function public.add_trip_stop(p_org uuid,p_trip uuid,p_name text,p_planned_at timestamptz default null) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_position integer; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.status not in ('draft','scheduled','vehicle_assigned','loading') then raise exception 'Trip cannot accept stops'; end if;
 if length(trim(p_name)) not between 2 and 160 then raise exception 'Invalid stop name'; end if;
 select coalesce(max(position),0)+1 into v_position from public.trip_stops where organization_id=p_org and trip_id=p_trip;
 insert into public.trip_stops(organization_id,trip_id,position,name,planned_at,created_by) values(p_org,p_trip,v_position,trim(p_name),p_planned_at,auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'trip.stop_added','trip_stop',v_id);
 return v_id; end $$;
create or replace function public.remove_trip_stop(p_org uuid,p_stop uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_stop public.trip_stops; v_trip public.trips; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_stop from public.trip_stops where organization_id=p_org and id=p_stop for update;
 if not found then raise exception 'Stop unavailable'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=v_stop.trip_id for update;
 if v_trip.status not in ('draft','scheduled','vehicle_assigned','loading') or v_stop.status<>'planned' then raise exception 'Stop cannot be removed'; end if;
 delete from public.trip_stops where id=p_stop;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'trip.stop_removed','trip_stop',p_stop); end $$;
create or replace function public.mark_trip_stop(p_org uuid,p_stop uuid,p_next text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_stop public.trip_stops; v_trip public.trips; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_stop from public.trip_stops where organization_id=p_org and id=p_stop for update;
 if not found then raise exception 'Stop unavailable'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=v_stop.trip_id;
 if v_trip.status not in ('dispatched','in_transit','arrived') or not ((v_stop.status='planned' and p_next='arrived') or (v_stop.status='arrived' and p_next='departed')) then raise exception 'Invalid stop transition'; end if;
 update public.trip_stops set status=p_next,arrived_at=case when p_next='arrived' then now() else arrived_at end,departed_at=case when p_next='departed' then now() else departed_at end where id=p_stop;
 insert into public.trip_events(organization_id,trip_id,from_status,to_status,notes,actor_id) values(p_org,v_stop.trip_id,v_trip.status,v_trip.status,'Stop '||v_stop.name||' '||p_next,auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'trip.stop_'||p_next,'trip_stop',p_stop); end $$;
create or replace function public.amend_lorry_receipt(p_org uuid,p_lr uuid,p_data jsonb,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_old public.lorry_receipts; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(p_reason))<5 then raise exception 'Reason required'; end if;
 select * into v_old from public.lorry_receipts where organization_id=p_org and id=p_lr for update;
 if not found or v_old.status<>'issued' then raise exception 'Issued LR required'; end if;
 if length(trim(coalesce(p_data->>'consignor','')))<2 or length(trim(coalesce(p_data->>'consignee','')))<2 then raise exception 'Invalid parties'; end if;
 update public.lorry_receipts set consignor=trim(p_data->>'consignor'),consignee=trim(p_data->>'consignee'),
 payment_terms=nullif(trim(p_data->>'payment_terms'),''),eway_bill_reference=nullif(trim(p_data->>'eway_bill_reference'),''),
 remarks=nullif(trim(p_data->>'remarks'),''),version=version+1 where id=p_lr;
 insert into public.lorry_receipt_events(organization_id,lorry_receipt_id,action,details,actor_id)
 values(p_org,p_lr,'amended',jsonb_build_object('reason',p_reason,'old',jsonb_build_object('consignor',v_old.consignor,'consignee',v_old.consignee,'payment_terms',v_old.payment_terms,'eway_bill_reference',v_old.eway_bill_reference,'remarks',v_old.remarks),'new',p_data),auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'lr.amended','lorry_receipt',p_lr); end $$;

create or replace function public.transition_trip(p_org uuid,p_trip uuid,p_next text,p_notes text default null) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_allowed text; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found then raise exception 'Trip unavailable'; end if;
 v_allowed:=case v_trip.status when 'draft' then 'scheduled' when 'scheduled' then 'vehicle_assigned' when 'vehicle_assigned' then 'loading' when 'loading' then 'dispatched' when 'dispatched' then 'in_transit' when 'in_transit' then 'arrived' when 'arrived' then 'unloading' when 'unloading' then 'delivered' when 'delivered' then 'pod_verified' when 'pod_verified' then 'settled' when 'settled' then 'closed' else null end;
 if p_next<>v_allowed and not (p_next='cancelled' and v_trip.status not in ('cancelled','delivered','pod_verified','settled','closed')) then raise exception 'Invalid trip transition'; end if;
 if p_next='vehicle_assigned' and (v_trip.vehicle_id is null or v_trip.driver_id is null) then raise exception 'Vehicle and driver required'; end if;
 if p_next='cancelled' and exists(select 1 from public.trip_bookings where organization_id=p_org and trip_id=p_trip and status='active') then raise exception 'Remove allocations before cancellation'; end if;
 update public.trips set status=p_next,actual_departure=case when p_next='dispatched' then now() else actual_departure end,actual_arrival=case when p_next='arrived' then now() else actual_arrival end where id=p_trip;
 if p_next in ('cancelled','delivered') and v_trip.vehicle_id is not null then
 update public.vehicles set status='available' where organization_id=p_org and id=v_trip.vehicle_id;
 update public.drivers set status='available' where organization_id=p_org and id=v_trip.driver_id;
 end if;
 if p_next in ('dispatched','in_transit') and v_trip.vehicle_id is not null then
 update public.vehicles set status='on_trip' where organization_id=p_org and id=v_trip.vehicle_id;
 update public.drivers set status='on_trip' where organization_id=p_org and id=v_trip.driver_id;
 end if;
 insert into public.trip_events(organization_id,trip_id,from_status,to_status,notes,actor_id) values(p_org,p_trip,v_trip.status,p_next,p_notes,auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),'trip.transitioned','trip',p_trip,jsonb_build_object('from',v_trip.status,'to',p_next));
 end $$;
create or replace function public.allocate_booking(p_org uuid,p_trip uuid,p_booking uuid,p_quantity numeric) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_booking public.bookings; v_vehicle public.vehicles; v_allocated numeric; v_weight numeric; v_total_weight numeric; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_booking from public.bookings where organization_id=p_org and id=p_booking for update;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if v_booking.id is null or v_trip.id is null or v_booking.status not in ('confirmed','partially_assigned','in_transit','partially_delivered') or v_trip.status<>'vehicle_assigned' or p_quantity<=0 then raise exception 'Confirmed booking and assigned trip required'; end if;
 select coalesce(sum(quantity),0) into v_allocated from public.trip_bookings where organization_id=p_org and booking_id=p_booking and status='active';
 if v_allocated+p_quantity>v_booking.quantity then raise exception 'Booking quantity exceeded'; end if;
 v_weight:=round(v_booking.weight_kg*p_quantity/v_booking.quantity,3);
 select * into v_vehicle from public.vehicles where organization_id=p_org and id=v_trip.vehicle_id;
 if v_booking.required_vehicle_type is not null and lower(v_booking.required_vehicle_type)<>lower(v_vehicle.vehicle_type) then raise exception 'Vehicle type mismatch'; end if;
 select coalesce(sum(weight_kg),0) into v_total_weight from public.trip_bookings where organization_id=p_org and trip_id=p_trip and status='active';
 if v_vehicle.payload_capacity is null or v_total_weight+v_weight>v_vehicle.payload_capacity*(case when v_vehicle.capacity_unit='tonne' then 1000 else 1 end) then raise exception 'Vehicle capacity exceeded'; end if;
 insert into public.trip_bookings(organization_id,trip_id,booking_id,quantity,weight_kg,created_by) values(p_org,p_trip,p_booking,p_quantity,v_weight,auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),'booking.allocated','trip_booking',v_id,jsonb_build_object('quantity',p_quantity)); return v_id; end $$;
create or replace function public.remove_allocation(p_org uuid,p_allocation uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_allocation public.trip_bookings; v_booking public.bookings; v_trip public.trips; v_remaining numeric; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_allocation from public.trip_bookings where organization_id=p_org and id=p_allocation for update;
 if not found or v_allocation.status<>'active' then raise exception 'Allocation unavailable'; end if;
 select * into v_booking from public.bookings where organization_id=p_org and id=v_allocation.booking_id for update;
 select * into v_trip from public.trips where organization_id=p_org and id=v_allocation.trip_id for update;
 if v_trip.status not in ('vehicle_assigned','loading') then raise exception 'Trip already in progress'; end if;
 if exists(select 1 from public.lorry_receipts where organization_id=p_org and trip_booking_id=p_allocation and status='issued') then raise exception 'LR must be resolved first'; end if;
 update public.trip_bookings set status='cancelled' where id=p_allocation;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'booking.deallocated','trip_booking',p_allocation);
 end $$;
create or replace function public.create_lorry_receipt(p_org uuid,p_trip_booking uuid) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_allocation public.trip_bookings; v_booking public.bookings; v_trip public.trips; v_vehicle public.vehicles; v_customer public.customers; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','operations_manager','booking_executive']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_allocation from public.trip_bookings where organization_id=p_org and id=p_trip_booking for update;
 if not found or v_allocation.status<>'active' then raise exception 'Allocation unavailable'; end if;
 select * into v_booking from public.bookings where organization_id=p_org and id=v_allocation.booking_id;
 select * into v_trip from public.trips where organization_id=p_org and id=v_allocation.trip_id;
 select * into v_vehicle from public.vehicles where organization_id=p_org and id=v_trip.vehicle_id;
 select * into v_customer from public.customers where organization_id=p_org and id=v_booking.customer_id;
 if v_trip.status in ('draft','scheduled','cancelled') then raise exception 'Assigned trip required'; end if;
 insert into public.lorry_receipts(organization_id,lr_number,trip_booking_id,consignor,consignee,customer_name,vehicle_number,origin,destination,material_description,quantity,weight_kg,freight_amount,payment_terms,eway_bill_reference,created_by)
 values(p_org,public.next_tenant_number(p_org,'lr'),p_trip_booking,v_booking.consignor,v_booking.consignee,v_customer.company_name,v_vehicle.registration_number,v_trip.origin,v_trip.destination,v_booking.material_description,v_allocation.quantity,v_allocation.weight_kg,round(v_booking.estimated_freight*v_allocation.quantity/v_booking.quantity,2),v_booking.payment_terms,v_booking.eway_bill_reference,auth.uid()) returning id into v_id;
 insert into public.lorry_receipt_events(organization_id,lorry_receipt_id,action,actor_id) values(p_org,v_id,'issued',auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'lr.issued','lorry_receipt',v_id); return v_id; end $$;

revoke all on function public.duplicate_booking(uuid,uuid),public.cancel_booking(uuid,uuid,text),public.add_trip_stop(uuid,uuid,text,timestamptz),public.remove_trip_stop(uuid,uuid),public.mark_trip_stop(uuid,uuid,text),public.amend_lorry_receipt(uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.duplicate_booking(uuid,uuid),public.cancel_booking(uuid,uuid,text),public.add_trip_stop(uuid,uuid,text,timestamptz),public.remove_trip_stop(uuid,uuid),public.mark_trip_stop(uuid,uuid,text),public.amend_lorry_receipt(uuid,uuid,jsonb,text) to authenticated;
