-- Phase 3 core operations. Review and apply only to confirmed development resources.
create table public.numbering_sequences (
 organization_id uuid not null references public.organizations(id) on delete restrict,
 kind text not null check(kind in ('booking','trip','lr')),
 next_value bigint not null check(next_value > 0),
 primary key(organization_id,kind)
);
create table public.bookings (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete restrict,
 booking_number text not null, customer_id uuid not null, branch_id uuid,
 consignor text not null, consignee text not null, pickup_address text not null, delivery_address text not null,
 booking_date date not null default current_date, expected_pickup date, expected_delivery date,
 material_description text not null, quantity numeric(14,3) not null check(quantity > 0), quantity_unit text not null check(quantity_unit in ('package','kg','tonne')),
 weight_kg numeric(14,3) not null check(weight_kg > 0), required_vehicle_type text,
 freight_method text not null check(freight_method in ('per_tonne','per_kg','per_km','per_vehicle','fixed','per_package')),
 freight_rate numeric(15,2) not null check(freight_rate >= 0), estimated_distance_km numeric(12,2) check(estimated_distance_km > 0),
 additional_charges numeric(15,2) not null default 0 check(additional_charges >= 0),
 estimated_freight numeric(17,2) generated always as (round(freight_rate * case freight_method
  when 'per_tonne' then weight_kg / 1000
  when 'per_kg' then weight_kg
  when 'per_km' then estimated_distance_km
  when 'per_vehicle' then 1
  when 'per_package' then quantity
  else 1 end + additional_charges,2)) stored,
 payment_terms text, special_instructions text, eway_bill_reference text,
 status text not null default 'draft' check(status in ('draft','confirmed','partially_assigned','assigned','in_transit','partially_delivered','delivered','cancelled')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,booking_number),
 foreign key(organization_id,customer_id) references public.customers(organization_id,id) on delete restrict,
 foreign key(organization_id,branch_id) references public.branches(organization_id,id) on delete restrict,
 check(expected_delivery is null or expected_pickup is null or expected_delivery>=expected_pickup),
 check(freight_method<>'per_km' or estimated_distance_km is not null),
 check(freight_method<>'per_package' or quantity_unit='package')
);
create index bookings_org_status_idx on public.bookings(organization_id,status,created_at desc);
create index bookings_customer_idx on public.bookings(organization_id,customer_id,created_at desc);
create table public.trips (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete restrict,
 trip_number text not null, branch_id uuid, vehicle_id uuid, driver_id uuid, vendor_id uuid,
 origin text not null, destination text not null, planned_departure timestamptz not null, planned_arrival timestamptz not null,
 actual_departure timestamptz, actual_arrival timestamptz, starting_odometer_km numeric(12,1), ending_odometer_km numeric(12,1),
 estimated_distance_km numeric(12,2) check(estimated_distance_km > 0), actual_distance_km numeric(12,2) check(actual_distance_km >= 0),
 status text not null default 'draft' check(status in ('draft','scheduled','vehicle_assigned','loading','dispatched','in_transit','arrived','unloading','delivered','pod_verified','settled','closed','cancelled')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,trip_number),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id) on delete restrict,
 foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id) on delete restrict,
 foreign key(organization_id,driver_id) references public.drivers(organization_id,id) on delete restrict,
 foreign key(organization_id,vendor_id) references public.transport_vendors(organization_id,id) on delete restrict,
 check(planned_arrival>planned_departure), check(ending_odometer_km is null or starting_odometer_km is null or ending_odometer_km>=starting_odometer_km)
);
create index trips_org_status_idx on public.trips(organization_id,status,planned_departure);
create index trips_vehicle_schedule_idx on public.trips(organization_id,vehicle_id,planned_departure,planned_arrival) where vehicle_id is not null and status not in ('cancelled','delivered','pod_verified','settled','closed');
create index trips_driver_schedule_idx on public.trips(organization_id,driver_id,planned_departure,planned_arrival) where driver_id is not null and status not in ('cancelled','delivered','pod_verified','settled','closed');
create table public.trip_bookings (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, trip_id uuid not null, booking_id uuid not null,
 quantity numeric(14,3) not null check(quantity>0), weight_kg numeric(14,3) not null check(weight_kg>0),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,trip_id,booking_id),
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 foreign key(organization_id,booking_id) references public.bookings(organization_id,id) on delete restrict
);
create index trip_bookings_booking_idx on public.trip_bookings(organization_id,booking_id);
create table public.trip_events (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, trip_id uuid not null,
 from_status text, to_status text not null, notes text, actor_id uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id), foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict
);
create index trip_events_timeline_idx on public.trip_events(organization_id,trip_id,created_at,id);
create table public.lorry_receipts (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, lr_number text not null, trip_booking_id uuid not null,
 lr_date date not null default current_date, consignor text not null, consignee text not null, customer_name text not null,
 vehicle_number text not null, origin text not null, destination text not null, material_description text not null,
 quantity numeric(14,3) not null check(quantity>0), weight_kg numeric(14,3) not null check(weight_kg>0),
 freight_amount numeric(17,2) not null check(freight_amount>=0), payment_terms text, eway_bill_reference text, remarks text,
 status text not null default 'issued' check(status in ('issued','cancelled')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,lr_number), unique(organization_id,trip_booking_id),
 foreign key(organization_id,trip_booking_id) references public.trip_bookings(organization_id,id) on delete restrict
);
create index lorry_receipts_org_created_idx on public.lorry_receipts(organization_id,created_at desc);
create table public.lorry_receipt_events (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, lorry_receipt_id uuid not null,
 action text not null check(action in ('issued','amended','cancelled')), details jsonb not null default '{}'::jsonb,
 actor_id uuid not null references auth.users(id), created_at timestamptz not null default now(),
 foreign key(organization_id,lorry_receipt_id) references public.lorry_receipts(organization_id,id) on delete restrict
);
create index lr_events_timeline_idx on public.lorry_receipt_events(organization_id,lorry_receipt_id,created_at);
create or replace function public.next_tenant_number(p_org uuid,p_kind text) returns text language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_n bigint; begin
 if p_kind not in ('booking','trip','lr') then raise exception 'Invalid numbering kind'; end if;
 insert into public.numbering_sequences(organization_id,kind,next_value) values(p_org,p_kind,2)
 on conflict(organization_id,kind) do update set next_value=public.numbering_sequences.next_value+1
 returning next_value-1 into v_n;
 return upper(p_kind)||'-'||to_char(now() at time zone 'UTC','YYYY')||'-'||lpad(v_n::text,6,'0');
 end $$;
revoke all on function public.next_tenant_number(uuid,text) from public,anon,authenticated;
create or replace function public.create_booking(p_org uuid,p_customer uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_id uuid; v_method text:=p_data->>'freight_method'; v_quantity numeric; v_weight numeric; v_rate numeric; v_distance numeric; begin
 if not public.has_org_role(p_org,array['owner','operations_manager','booking_executive']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if not exists(select 1 from public.customers where organization_id=p_org and id=p_customer and status='active') then raise exception 'Active customer required'; end if;
 v_quantity:=(p_data->>'quantity')::numeric; v_weight:=(p_data->>'weight_kg')::numeric; v_rate:=(p_data->>'freight_rate')::numeric; v_distance:=nullif(p_data->>'estimated_distance_km','')::numeric;
 if v_quantity<=0 or v_weight<=0 or v_rate<0 or (v_method='per_km' and (v_distance is null or v_distance<=0)) then raise exception 'Invalid freight'; end if;
 insert into public.bookings(organization_id,booking_number,customer_id,branch_id,consignor,consignee,pickup_address,delivery_address,booking_date,expected_pickup,expected_delivery,material_description,quantity,quantity_unit,weight_kg,required_vehicle_type,freight_method,freight_rate,estimated_distance_km,additional_charges,payment_terms,special_instructions,eway_bill_reference,created_by)
 values(p_org,public.next_tenant_number(p_org,'booking'),p_customer,nullif(p_data->>'branch_id','')::uuid,trim(p_data->>'consignor'),trim(p_data->>'consignee'),trim(p_data->>'pickup_address'),trim(p_data->>'delivery_address'),coalesce(nullif(p_data->>'booking_date','')::date,current_date),nullif(p_data->>'expected_pickup','')::date,nullif(p_data->>'expected_delivery','')::date,trim(p_data->>'material_description'),v_quantity,p_data->>'quantity_unit',v_weight,nullif(p_data->>'required_vehicle_type',''),v_method,v_rate,v_distance,coalesce(nullif(p_data->>'additional_charges','')::numeric,0),nullif(p_data->>'payment_terms',''),nullif(p_data->>'special_instructions',''),nullif(p_data->>'eway_bill_reference',''),auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'booking.created','booking',v_id);
 return v_id; end $$;
create or replace function public.confirm_booking(p_org uuid,p_booking uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 begin if not public.has_org_role(p_org,array['owner','operations_manager','booking_executive']::public.member_role[]) then raise exception 'Forbidden'; end if;
 update public.bookings set status='confirmed' where organization_id=p_org and id=p_booking and status='draft';
 if not found then raise exception 'Draft booking required'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'booking.confirmed','booking',p_booking); end $$;
create or replace function public.create_trip(p_org uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_id uuid; begin if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 insert into public.trips(organization_id,trip_number,branch_id,origin,destination,planned_departure,planned_arrival,estimated_distance_km,created_by)
 values(p_org,public.next_tenant_number(p_org,'trip'),nullif(p_data->>'branch_id','')::uuid,trim(p_data->>'origin'),trim(p_data->>'destination'),(p_data->>'planned_departure')::timestamptz,(p_data->>'planned_arrival')::timestamptz,nullif(p_data->>'estimated_distance_km','')::numeric,auth.uid()) returning id into v_id;
 insert into public.trip_events(organization_id,trip_id,from_status,to_status,actor_id) values(p_org,v_id,null,'draft',auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'trip.created','trip',v_id); return v_id; end $$;
create or replace function public.transition_trip(p_org uuid,p_trip uuid,p_next text,p_notes text default null) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_allowed text; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found then raise exception 'Trip unavailable'; end if;
 v_allowed:=case v_trip.status when 'draft' then 'scheduled' when 'scheduled' then 'vehicle_assigned' when 'vehicle_assigned' then 'loading' when 'loading' then 'dispatched' when 'dispatched' then 'in_transit' when 'in_transit' then 'arrived' when 'arrived' then 'unloading' when 'unloading' then 'delivered' when 'delivered' then 'pod_verified' when 'pod_verified' then 'settled' when 'settled' then 'closed' else null end;
 if p_next<>v_allowed and not (p_next='cancelled' and v_trip.status not in ('cancelled','delivered','pod_verified','settled','closed')) then raise exception 'Invalid trip transition'; end if;
 if p_next='vehicle_assigned' and (v_trip.vehicle_id is null or v_trip.driver_id is null) then raise exception 'Vehicle and driver required'; end if;
 if p_next='cancelled' and exists(select 1 from public.trip_bookings where organization_id=p_org and trip_id=p_trip) then raise exception 'Remove allocations before cancellation'; end if;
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
create or replace function public.assign_trip(p_org uuid,p_trip uuid,p_vehicle uuid,p_driver uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_vehicle public.vehicles; v_driver public.drivers; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.status<>'scheduled' then raise exception 'Scheduled trip required'; end if;
 select * into v_vehicle from public.vehicles where organization_id=p_org and id=p_vehicle for update;
 select * into v_driver from public.drivers where organization_id=p_org and id=p_driver for update;
 if v_vehicle.id is null or v_driver.id is null or v_vehicle.status not in ('available','reserved') or v_driver.status not in ('available','assigned') then raise exception 'Vehicle or driver unavailable'; end if;
 if exists(select 1 from public.trips t where t.organization_id=p_org and t.id<>p_trip and t.status not in ('cancelled','delivered','pod_verified','settled','closed') and (t.vehicle_id=p_vehicle or t.driver_id=p_driver) and tstzrange(t.planned_departure,t.planned_arrival,'[)') && tstzrange(v_trip.planned_departure,v_trip.planned_arrival,'[)')) then raise exception 'Overlapping assignment'; end if;
 update public.trips set vehicle_id=p_vehicle,driver_id=p_driver,vendor_id=v_vehicle.vendor_id,status='vehicle_assigned' where id=p_trip;
 update public.vehicles set status='reserved' where id=p_vehicle;
 update public.drivers set status='assigned' where id=p_driver;
 insert into public.trip_events(organization_id,trip_id,from_status,to_status,actor_id) values(p_org,p_trip,'scheduled','vehicle_assigned',auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'trip.assigned','trip',p_trip); end $$;
create or replace function public.allocate_booking(p_org uuid,p_trip uuid,p_booking uuid,p_quantity numeric) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_booking public.bookings; v_vehicle public.vehicles; v_allocated numeric; v_weight numeric; v_total_weight numeric; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_booking from public.bookings where organization_id=p_org and id=p_booking for update;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if v_booking.id is null or v_trip.id is null or v_booking.status not in ('confirmed','partially_assigned') or v_trip.status<>'vehicle_assigned' or p_quantity<=0 then raise exception 'Confirmed booking and assigned trip required'; end if;
 select coalesce(sum(quantity),0) into v_allocated from public.trip_bookings where organization_id=p_org and booking_id=p_booking;
 if v_allocated+p_quantity>v_booking.quantity then raise exception 'Booking quantity exceeded'; end if;
 v_weight:=round(v_booking.weight_kg*p_quantity/v_booking.quantity,3);
 select * into v_vehicle from public.vehicles where organization_id=p_org and id=v_trip.vehicle_id;
 if v_booking.required_vehicle_type is not null and lower(v_booking.required_vehicle_type)<>lower(v_vehicle.vehicle_type) then raise exception 'Vehicle type mismatch'; end if;
 select coalesce(sum(weight_kg),0) into v_total_weight from public.trip_bookings where organization_id=p_org and trip_id=p_trip;
 if v_vehicle.payload_capacity is null or v_total_weight+v_weight>v_vehicle.payload_capacity*(case when v_vehicle.capacity_unit='tonne' then 1000 else 1 end) then raise exception 'Vehicle capacity exceeded'; end if;
 insert into public.trip_bookings(organization_id,trip_id,booking_id,quantity,weight_kg,created_by) values(p_org,p_trip,p_booking,p_quantity,v_weight,auth.uid()) returning id into v_id;
 update public.bookings set status=case when v_allocated+p_quantity=v_booking.quantity then 'assigned' else 'partially_assigned' end where id=p_booking;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),'booking.allocated','trip_booking',v_id,jsonb_build_object('quantity',p_quantity)); return v_id; end $$;
create or replace function public.remove_allocation(p_org uuid,p_allocation uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_allocation public.trip_bookings; v_booking public.bookings; v_trip public.trips; v_remaining numeric; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_allocation from public.trip_bookings where organization_id=p_org and id=p_allocation for update;
 if not found then raise exception 'Allocation unavailable'; end if;
 select * into v_booking from public.bookings where organization_id=p_org and id=v_allocation.booking_id for update;
 select * into v_trip from public.trips where organization_id=p_org and id=v_allocation.trip_id for update;
 if v_trip.status not in ('vehicle_assigned','loading') then raise exception 'Trip already in progress'; end if;
 if exists(select 1 from public.lorry_receipts where organization_id=p_org and trip_booking_id=p_allocation) then raise exception 'LR must be resolved first'; end if;
 delete from public.trip_bookings where id=p_allocation;
 select coalesce(sum(quantity),0) into v_remaining from public.trip_bookings where organization_id=p_org and booking_id=v_booking.id;
 update public.bookings set status=case when v_remaining=0 then 'confirmed' when v_remaining=v_booking.quantity then 'assigned' else 'partially_assigned' end where id=v_booking.id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'booking.deallocated','trip_booking',p_allocation);
 end $$;
create or replace function public.create_lorry_receipt(p_org uuid,p_trip_booking uuid) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_allocation public.trip_bookings; v_booking public.bookings; v_trip public.trips; v_vehicle public.vehicles; v_customer public.customers; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','operations_manager','booking_executive']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_allocation from public.trip_bookings where organization_id=p_org and id=p_trip_booking for update;
 if not found then raise exception 'Allocation unavailable'; end if;
 select * into v_booking from public.bookings where organization_id=p_org and id=v_allocation.booking_id;
 select * into v_trip from public.trips where organization_id=p_org and id=v_allocation.trip_id;
 select * into v_vehicle from public.vehicles where organization_id=p_org and id=v_trip.vehicle_id;
 select * into v_customer from public.customers where organization_id=p_org and id=v_booking.customer_id;
 if v_trip.status in ('draft','scheduled','cancelled') then raise exception 'Assigned trip required'; end if;
 insert into public.lorry_receipts(organization_id,lr_number,trip_booking_id,consignor,consignee,customer_name,vehicle_number,origin,destination,material_description,quantity,weight_kg,freight_amount,payment_terms,eway_bill_reference,created_by)
 values(p_org,public.next_tenant_number(p_org,'lr'),p_trip_booking,v_booking.consignor,v_booking.consignee,v_customer.company_name,v_vehicle.registration_number,v_trip.origin,v_trip.destination,v_booking.material_description,v_allocation.quantity,v_allocation.weight_kg,round(v_booking.estimated_freight*v_allocation.quantity/v_booking.quantity,2),v_booking.payment_terms,v_booking.eway_bill_reference,auth.uid()) returning id into v_id;
 insert into public.lorry_receipt_events(organization_id,lorry_receipt_id,action,actor_id) values(p_org,v_id,'issued',auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'lr.issued','lorry_receipt',v_id); return v_id; end $$;
create or replace function public.cancel_lorry_receipt(p_org uuid,p_lr uuid,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 begin if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(p_reason))<5 then raise exception 'Reason required'; end if;
 update public.lorry_receipts set status='cancelled' where organization_id=p_org and id=p_lr and status='issued';
 if not found then raise exception 'Issued LR required'; end if;
 insert into public.lorry_receipt_events(organization_id,lorry_receipt_id,action,details,actor_id) values(p_org,p_lr,'cancelled',jsonb_build_object('reason',p_reason),auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'lr.cancelled','lorry_receipt',p_lr); end $$;
do $$ declare t text; begin foreach t in array array['bookings','trips','lorry_receipts'] loop
 execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',t||'_touch',t);
 end loop; end $$;
do $$ declare t text; begin foreach t in array array['numbering_sequences','bookings','trips','trip_bookings','trip_events','lorry_receipts','lorry_receipt_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop; end $$;
create policy bookings_select on public.bookings for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
create policy trips_select on public.trips for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
create policy trip_bookings_select on public.trip_bookings for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
create policy trip_events_select on public.trip_events for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
create policy lorry_receipts_select on public.lorry_receipts for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
create policy lorry_receipt_events_select on public.lorry_receipt_events for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
grant select on public.bookings,public.trips,public.trip_bookings,public.trip_events,public.lorry_receipts,public.lorry_receipt_events to authenticated;
revoke all on function public.create_booking(uuid,uuid,jsonb),public.confirm_booking(uuid,uuid),public.create_trip(uuid,jsonb),public.transition_trip(uuid,uuid,text,text),public.assign_trip(uuid,uuid,uuid,uuid),public.allocate_booking(uuid,uuid,uuid,numeric),public.remove_allocation(uuid,uuid),public.create_lorry_receipt(uuid,uuid),public.cancel_lorry_receipt(uuid,uuid,text) from public,anon;
grant execute on function public.create_booking(uuid,uuid,jsonb),public.confirm_booking(uuid,uuid),public.create_trip(uuid,jsonb),public.transition_trip(uuid,uuid,text,text),public.assign_trip(uuid,uuid,uuid,uuid),public.allocate_booking(uuid,uuid,uuid,numeric),public.remove_allocation(uuid,uuid),public.create_lorry_receipt(uuid,uuid),public.cancel_lorry_receipt(uuid,uuid,text) to authenticated;
