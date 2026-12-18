-- Phase 4 driver operations on the confirmed disposable development project.
-- A driver account must be explicitly linked to one driver record per organization.
alter table public.drivers add column auth_user_id uuid references auth.users(id) on delete set null;
create unique index drivers_org_auth_user_idx on public.drivers(organization_id,auth_user_id) where auth_user_id is not null;
create or replace function public.guard_driver_identity() returns trigger language plpgsql set search_path=pg_catalog as $$
 begin
 if (tg_op='INSERT' and new.auth_user_id is not null or tg_op='UPDATE' and new.auth_user_id is distinct from old.auth_user_id) and current_user<>'postgres' then
 raise exception 'Driver account links require manager workflow'; end if;
 return new; end $$;
create trigger drivers_identity_guard before insert or update on public.drivers for each row execute function public.guard_driver_identity();
revoke all on function public.guard_driver_identity() from public,anon,authenticated;
create or replace function public.link_driver_user(p_org uuid,p_driver uuid,p_user uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_driver public.drivers; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_driver from public.drivers where organization_id=p_org and id=p_driver for update;
 if not found then raise exception 'Driver unavailable'; end if;
 if p_user is not null and not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_user and role='driver' and status='active') then raise exception 'Active driver membership required'; end if;
 if p_user is null and exists(select 1 from public.trips where organization_id=p_org and driver_id=p_driver and status in ('vehicle_assigned','loading','dispatched','in_transit','arrived','unloading')) then raise exception 'Driver has active trips'; end if;
 update public.drivers set auth_user_id=p_user where id=p_driver;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),'driver.account_linked','driver',p_driver,jsonb_build_object('user_id',p_user));
 end $$;
create or replace function public.is_assigned_driver(p_org uuid,p_trip uuid) returns boolean language sql stable security definer set search_path=pg_catalog,extensions as $$
 select public.has_org_role(p_org,array['driver']::public.member_role[]) and exists(
 select 1 from public.trips t join public.drivers d on d.organization_id=t.organization_id and d.id=t.driver_id
 where t.organization_id=p_org and t.id=p_trip and d.auth_user_id=auth.uid()) $$;
revoke all on function public.is_assigned_driver(uuid,uuid) from public,anon;
grant execute on function public.is_assigned_driver(uuid,uuid) to authenticated;
create policy trips_driver_select on public.trips for select to authenticated using(public.is_assigned_driver(organization_id,id));
create policy trip_bookings_driver_select on public.trip_bookings for select to authenticated using(public.is_assigned_driver(organization_id,trip_id));
create policy bookings_driver_select on public.bookings for select to authenticated using(exists(select 1 from public.trip_bookings a where a.organization_id=bookings.organization_id and a.booking_id=bookings.id and a.status='active' and public.is_assigned_driver(a.organization_id,a.trip_id)));
create policy trip_stops_driver_select on public.trip_stops for select to authenticated using(public.is_assigned_driver(organization_id,trip_id));
create policy trip_events_driver_select on public.trip_events for select to authenticated using(public.is_assigned_driver(organization_id,trip_id));
create policy lorry_receipts_driver_select on public.lorry_receipts for select to authenticated using(exists(select 1 from public.trip_bookings a where a.organization_id=lorry_receipts.organization_id and a.id=lorry_receipts.trip_booking_id and public.is_assigned_driver(a.organization_id,a.trip_id)));
create policy vehicles_driver_select on public.vehicles for select to authenticated using(exists(select 1 from public.trips t where t.organization_id=vehicles.organization_id and t.vehicle_id=vehicles.id and public.is_assigned_driver(t.organization_id,t.id)));
create table public.vehicle_locations (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, trip_id uuid not null, vehicle_id uuid not null,
 driver_user_id uuid not null references auth.users(id), latitude numeric(9,6) not null check(latitude between -90 and 90),
 longitude numeric(9,6) not null check(longitude between -180 and 180), accuracy_m numeric(9,2) check(accuracy_m between 0 and 100000),
 speed_kmh numeric(8,2) check(speed_kmh between 0 and 400), heading_deg numeric(6,2) check(heading_deg between 0 and 360),
 source text not null check(source in ('manual','browser_permission')), recorded_at timestamptz not null default now(),
 idempotency_key uuid not null, unique(organization_id,id), unique(organization_id,idempotency_key),
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id) on delete restrict
);
create index vehicle_locations_history_idx on public.vehicle_locations(organization_id,trip_id,recorded_at desc);
create index vehicle_locations_vehicle_idx on public.vehicle_locations(organization_id,vehicle_id,recorded_at desc);
create table public.trip_expenses (
 id uuid primary key, organization_id uuid not null, trip_id uuid not null, driver_id uuid not null, submitted_by uuid not null references auth.users(id),
 category text not null check(category in ('diesel','toll','driver_allowance','food','parking','loading','unloading','repairs','highway_charges','detention','other')),
 amount numeric(15,2) not null check(amount>0 and amount<=1000000), expense_date date not null,
 payment_method text not null check(payment_method in ('cash','upi','card','bank_transfer','company_account')),
 receipt_path text unique, notes text check(length(notes)<=1000), status text not null default 'submitted' check(status in ('submitted','under_review','approved','rejected')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(organization_id,id),
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 foreign key(organization_id,driver_id) references public.drivers(organization_id,id) on delete restrict,
 check(receipt_path is null or receipt_path like organization_id::text||'/'||trip_id::text||'/'||id::text||'/%')
);
create index trip_expenses_trip_idx on public.trip_expenses(organization_id,trip_id,created_at desc);
create trigger trip_expenses_touch before update on public.trip_expenses for each row execute function public.touch_updated_at();
create table public.proof_of_delivery (
 id uuid primary key, organization_id uuid not null, trip_id uuid not null, trip_booking_id uuid not null,
 submitted_by uuid not null references auth.users(id), receiver_name text not null check(length(trim(receiver_name)) between 2 and 160),
 receiver_acknowledged boolean not null, delivery_date date not null, delivered_quantity numeric(14,3) not null check(delivered_quantity>=0),
 damaged_quantity numeric(14,3) not null default 0 check(damaged_quantity>=0), missing_quantity numeric(14,3) not null default 0 check(missing_quantity>=0),
 notes text check(length(notes)<=1000), image_path text not null unique, mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
 size_bytes integer not null check(size_bytes between 1 and 10485760), status text not null default 'submitted' check(status in ('submitted','verified','rejected')),
 reviewed_by uuid references auth.users(id), reviewed_at timestamptz, rejection_reason text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(organization_id,id),
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 foreign key(organization_id,trip_booking_id) references public.trip_bookings(organization_id,id) on delete restrict,
 check(image_path like organization_id::text||'/'||trip_id::text||'/'||id::text||'/%'),
 check((status='rejected' and rejection_reason is not null) or (status<>'rejected' and rejection_reason is null))
);
create unique index proof_of_delivery_current_idx on public.proof_of_delivery(organization_id,trip_booking_id) where status in ('submitted','verified');
create index proof_of_delivery_trip_idx on public.proof_of_delivery(organization_id,trip_id,created_at desc);
create trigger proof_of_delivery_touch before update on public.proof_of_delivery for each row execute function public.touch_updated_at();
create table public.driver_issues (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, trip_id uuid not null, reported_by uuid not null references auth.users(id),
 description text not null check(length(trim(description)) between 5 and 1000), status text not null default 'open' check(status in ('open','resolved')),
 resolved_by uuid references auth.users(id), resolved_at timestamptz, created_at timestamptz not null default now(), unique(organization_id,id),
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict
);
create index driver_issues_trip_idx on public.driver_issues(organization_id,trip_id,created_at desc);
do $$ declare t text; begin foreach t in array array['vehicle_locations','trip_expenses','proof_of_delivery','driver_issues'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop; end $$;
create policy vehicle_locations_select on public.vehicle_locations for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]) or public.is_assigned_driver(organization_id,trip_id));
create policy trip_expenses_select on public.trip_expenses for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[]) or (submitted_by=auth.uid() and public.is_assigned_driver(organization_id,trip_id)));
create policy proof_of_delivery_select on public.proof_of_delivery for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive']::public.member_role[]) or (submitted_by=auth.uid() and public.is_assigned_driver(organization_id,trip_id)));
create policy driver_issues_select on public.driver_issues for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]) or (reported_by=auth.uid() and public.is_assigned_driver(organization_id,trip_id)));
create or replace function public.driver_transition_trip(p_org uuid,p_trip uuid,p_next text,p_note text default null) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_expected text; begin
 if not public.is_assigned_driver(p_org,p_trip) then raise exception 'Forbidden'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found then raise exception 'Trip unavailable'; end if;
 v_expected:=case v_trip.status when 'loading' then 'dispatched' when 'dispatched' then 'in_transit' when 'in_transit' then 'arrived' when 'arrived' then 'unloading' when 'unloading' then 'delivered' else null end;
 if p_next is distinct from v_expected or length(coalesce(p_note,''))>500 then raise exception 'Invalid driver transition'; end if;
 if p_next='delivered' and not exists(select 1 from public.trip_bookings where organization_id=p_org and trip_id=p_trip and status='active') then raise exception 'No active cargo'; end if;
 update public.trips set status=p_next,actual_departure=case when p_next='dispatched' then now() else actual_departure end,actual_arrival=case when p_next='arrived' then now() else actual_arrival end where id=p_trip;
 if p_next='dispatched' then update public.vehicles set status='on_trip' where organization_id=p_org and id=v_trip.vehicle_id; update public.drivers set status='on_trip' where organization_id=p_org and id=v_trip.driver_id; end if;
 if p_next='delivered' then update public.vehicles set status='available' where organization_id=p_org and id=v_trip.vehicle_id; update public.drivers set status='available' where organization_id=p_org and id=v_trip.driver_id; end if;
 insert into public.trip_events(organization_id,trip_id,from_status,to_status,notes,actor_id) values(p_org,p_trip,v_trip.status,p_next,nullif(trim(p_note),''),auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),'trip.driver_transition','trip',p_trip,jsonb_build_object('from',v_trip.status,'to',p_next)); end $$;
create or replace function public.record_driver_location(p_org uuid,p_trip uuid,p_lat numeric,p_lng numeric,p_accuracy numeric,p_source text,p_key uuid,p_speed numeric default null,p_heading numeric default null) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_existing public.vehicle_locations; v_id uuid; begin
 if p_key is null or not public.is_assigned_driver(p_org,p_trip) then raise exception 'Forbidden'; end if;
 select * into v_existing from public.vehicle_locations where organization_id=p_org and idempotency_key=p_key;
 if found then if v_existing.trip_id<>p_trip or v_existing.driver_user_id<>auth.uid() then raise exception 'Idempotency key conflict'; end if; return v_existing.id; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.status not in ('dispatched','in_transit','arrived','unloading') or v_trip.vehicle_id is null then raise exception 'Active assigned trip required'; end if;
 if p_lat not between -90 and 90 or p_lng not between -180 and 180 or (p_accuracy is not null and p_accuracy not between 0 and 100000) or (p_speed is not null and p_speed not between 0 and 400) or (p_heading is not null and p_heading not between 0 and 360) or p_source not in ('manual','browser_permission') then raise exception 'Invalid location'; end if;
 insert into public.vehicle_locations(organization_id,trip_id,vehicle_id,driver_user_id,latitude,longitude,accuracy_m,speed_kmh,heading_deg,source,idempotency_key)
 values(p_org,p_trip,v_trip.vehicle_id,auth.uid(),p_lat,p_lng,p_accuracy,p_speed,p_heading,p_source,p_key)
 on conflict(organization_id,idempotency_key) do nothing returning id into v_id;
 if v_id is null then select * into v_existing from public.vehicle_locations where organization_id=p_org and idempotency_key=p_key; if v_existing.trip_id<>p_trip or v_existing.driver_user_id<>auth.uid() then raise exception 'Idempotency key conflict'; end if; return v_existing.id; end if;
 return v_id; end $$;
create or replace function public.submit_driver_expense(p_org uuid,p_trip uuid,p_expense uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_existing public.trip_expenses; v_amount numeric; v_date date; v_category text:=p_data->>'category'; v_method text:=p_data->>'payment_method'; v_path text:=nullif(p_data->>'receipt_path',''); begin
 if p_expense is null or not public.is_assigned_driver(p_org,p_trip) then raise exception 'Forbidden'; end if;
 select * into v_existing from public.trip_expenses where id=p_expense;
 if found then if v_existing.organization_id<>p_org or v_existing.trip_id<>p_trip or v_existing.submitted_by<>auth.uid() then raise exception 'Expense ID conflict'; end if; return p_expense; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.status not in ('dispatched','in_transit','arrived','unloading','delivered') then raise exception 'Active or recently delivered trip required'; end if;
 v_amount:=(p_data->>'amount')::numeric; v_date:=(p_data->>'expense_date')::date;
 if v_amount is null or v_amount<=0 or v_amount>1000000 or scale(v_amount)>2 or v_date is null or v_date>current_date+1 or v_date<current_date-90 or v_category not in ('diesel','toll','driver_allowance','food','parking','loading','unloading','repairs','highway_charges','detention','other') or v_method not in ('cash','upi','card','bank_transfer','company_account') or length(coalesce(p_data->>'notes',''))>1000 then raise exception 'Invalid expense'; end if;
 if v_path is not null and (v_path not like p_org::text||'/'||p_trip::text||'/'||p_expense::text||'/%' or not exists(select 1 from storage.objects where bucket_id='driver-evidence' and name=v_path)) then raise exception 'Receipt upload missing'; end if;
 insert into public.trip_expenses(id,organization_id,trip_id,driver_id,submitted_by,category,amount,expense_date,payment_method,receipt_path,notes)
 values(p_expense,p_org,p_trip,v_trip.driver_id,auth.uid(),v_category,v_amount,v_date,v_method,v_path,nullif(trim(p_data->>'notes'),''));
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'expense.submitted','trip_expense',p_expense); return p_expense; end $$;
create or replace function public.submit_driver_pod(p_org uuid,p_trip uuid,p_pod uuid,p_allocation uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_allocation public.trip_bookings; v_existing public.proof_of_delivery; v_delivered numeric; v_damaged numeric; v_missing numeric; v_path text:=p_data->>'image_path'; v_mime text:=p_data->>'mime_type'; v_size integer; begin
 if p_pod is null or not public.is_assigned_driver(p_org,p_trip) then raise exception 'Forbidden'; end if;
 select * into v_existing from public.proof_of_delivery where id=p_pod;
 if found then if v_existing.organization_id<>p_org or v_existing.trip_id<>p_trip or v_existing.submitted_by<>auth.uid() then raise exception 'POD ID conflict'; end if; return p_pod; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.status not in ('unloading','delivered') then raise exception 'Delivery stage required'; end if;
 select * into v_allocation from public.trip_bookings where organization_id=p_org and trip_id=p_trip and id=p_allocation and status='active';
 if not found then raise exception 'Allocation unavailable'; end if;
 v_delivered:=(p_data->>'delivered_quantity')::numeric;v_damaged:=coalesce((p_data->>'damaged_quantity')::numeric,0);v_missing:=coalesce((p_data->>'missing_quantity')::numeric,0);v_size:=(p_data->>'size_bytes')::integer;
 if length(trim(coalesce(p_data->>'receiver_name',''))) not between 2 and 160 or (p_data->>'receiver_acknowledged')::boolean is distinct from true or (p_data->>'delivery_date')::date is null or (p_data->>'delivery_date')::date>current_date+1 or v_delivered is null or v_delivered<0 or v_damaged<0 or v_missing<0 or v_delivered+v_damaged+v_missing>v_allocation.quantity or v_delivered+v_damaged+v_missing=0 or length(coalesce(p_data->>'notes',''))>1000 or v_mime not in ('image/jpeg','image/png','image/webp') or v_size not between 1 and 10485760 then raise exception 'Invalid POD'; end if;
 if v_path not like p_org::text||'/'||p_trip::text||'/'||p_pod::text||'/%' or not exists(select 1 from storage.objects where bucket_id='driver-evidence' and name=v_path) then raise exception 'POD image missing'; end if;
 insert into public.proof_of_delivery(id,organization_id,trip_id,trip_booking_id,submitted_by,receiver_name,receiver_acknowledged,delivery_date,delivered_quantity,damaged_quantity,missing_quantity,notes,image_path,mime_type,size_bytes)
 values(p_pod,p_org,p_trip,p_allocation,auth.uid(),trim(p_data->>'receiver_name'),true,(p_data->>'delivery_date')::date,v_delivered,v_damaged,v_missing,nullif(trim(p_data->>'notes'),''),v_path,v_mime,v_size);
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'pod.submitted','proof_of_delivery',p_pod); return p_pod; end $$;
create or replace function public.review_driver_pod(p_org uuid,p_pod uuid,p_approve boolean,p_reason text default null) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_pod public.proof_of_delivery; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_pod from public.proof_of_delivery where organization_id=p_org and id=p_pod for update;
 if not found or v_pod.status<>'submitted' or p_approve is null then raise exception 'Submitted POD required'; end if;
 if not p_approve and length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Rejection reason required'; end if;
 update public.proof_of_delivery set status=case when p_approve then 'verified' else 'rejected' end,reviewed_by=auth.uid(),reviewed_at=now(),rejection_reason=case when p_approve then null else trim(p_reason) end where id=p_pod;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),case when p_approve then 'pod.verified' else 'pod.rejected' end,'proof_of_delivery',p_pod,jsonb_build_object('reason',p_reason)); end $$;
create or replace function public.report_driver_issue(p_org uuid,p_trip uuid,p_issue uuid,p_description text) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_existing public.driver_issues; begin
 if p_issue is null or not public.is_assigned_driver(p_org,p_trip) then raise exception 'Forbidden'; end if;
 select * into v_existing from public.driver_issues where id=p_issue;
 if found then if v_existing.organization_id<>p_org or v_existing.trip_id<>p_trip or v_existing.reported_by<>auth.uid() then raise exception 'Issue ID conflict'; end if; return p_issue; end if;
 if length(trim(coalesce(p_description,''))) not between 5 and 1000 or not exists(select 1 from public.trips where organization_id=p_org and id=p_trip and status in ('vehicle_assigned','loading','dispatched','in_transit','arrived','unloading')) then raise exception 'Invalid issue'; end if;
 insert into public.driver_issues(id,organization_id,trip_id,reported_by,description) values(p_issue,p_org,p_trip,auth.uid(),trim(p_description));
 insert into public.trip_events(organization_id,trip_id,from_status,to_status,notes,actor_id) select p_org,p_trip,status,status,'Issue reported: '||left(trim(p_description),400),auth.uid() from public.trips where id=p_trip;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'trip.issue_reported','driver_issue',p_issue); return p_issue; end $$;
revoke all on function public.link_driver_user(uuid,uuid,uuid),public.driver_transition_trip(uuid,uuid,text,text),public.record_driver_location(uuid,uuid,numeric,numeric,numeric,text,uuid,numeric,numeric),public.submit_driver_expense(uuid,uuid,uuid,jsonb),public.submit_driver_pod(uuid,uuid,uuid,uuid,jsonb),public.review_driver_pod(uuid,uuid,boolean,text),public.report_driver_issue(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.link_driver_user(uuid,uuid,uuid),public.driver_transition_trip(uuid,uuid,text,text),public.record_driver_location(uuid,uuid,numeric,numeric,numeric,text,uuid,numeric,numeric),public.submit_driver_expense(uuid,uuid,uuid,jsonb),public.submit_driver_pod(uuid,uuid,uuid,uuid,jsonb),public.review_driver_pod(uuid,uuid,boolean,text),public.report_driver_issue(uuid,uuid,uuid,text) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('driver-evidence','driver-evidence',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
create policy driver_evidence_upload on storage.objects for insert to authenticated with check(bucket_id='driver-evidence' and exists(
 select 1 from public.trips t where t.organization_id::text=split_part(name,'/',1) and t.id::text=split_part(name,'/',2) and t.status in ('dispatched','in_transit','arrived','unloading','delivered') and public.is_assigned_driver(t.organization_id,t.id)
));
create policy driver_evidence_read on storage.objects for select to authenticated using(bucket_id='driver-evidence' and (
 exists(select 1 from public.trip_expenses e where e.receipt_path=name and (public.has_org_role(e.organization_id,array['owner','operations_manager','accountant']::public.member_role[]) or (e.submitted_by=auth.uid() and public.is_assigned_driver(e.organization_id,e.trip_id))))
 or exists(select 1 from public.proof_of_delivery p where p.image_path=name and (public.has_org_role(p.organization_id,array['owner','operations_manager','booking_executive']::public.member_role[]) or (p.submitted_by=auth.uid() and public.is_assigned_driver(p.organization_id,p.trip_id))))
));
create policy driver_evidence_cleanup on storage.objects for delete to authenticated using(bucket_id='driver-evidence' and exists(
 select 1 from public.trips t where t.organization_id::text=split_part(name,'/',1) and t.id::text=split_part(name,'/',2) and public.is_assigned_driver(t.organization_id,t.id)
) and not exists(select 1 from public.trip_expenses where receipt_path=name) and not exists(select 1 from public.proof_of_delivery where image_path=name));

-- Manager POD verification is required before the trip can advance beyond delivery.
create or replace function public.transition_trip(p_org uuid,p_trip uuid,p_next text,p_notes text default null) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_allowed text; begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found then raise exception 'Trip unavailable'; end if;
 v_allowed:=case v_trip.status when 'draft' then 'scheduled' when 'scheduled' then 'vehicle_assigned' when 'vehicle_assigned' then 'loading' when 'loading' then 'dispatched' when 'dispatched' then 'in_transit' when 'in_transit' then 'arrived' when 'arrived' then 'unloading' when 'unloading' then 'delivered' when 'delivered' then 'pod_verified' when 'pod_verified' then 'settled' when 'settled' then 'closed' else null end;
 if p_next<>v_allowed and not (p_next='cancelled' and v_trip.status not in ('cancelled','delivered','pod_verified','settled','closed')) then raise exception 'Invalid trip transition'; end if;
 if p_next='vehicle_assigned' and (v_trip.vehicle_id is null or v_trip.driver_id is null) then raise exception 'Vehicle and driver required'; end if;
 if p_next='cancelled' and exists(select 1 from public.trip_bookings where organization_id=p_org and trip_id=p_trip and status='active') then raise exception 'Remove allocations before cancellation'; end if;
 if p_next='pod_verified' and (not exists(select 1 from public.trip_bookings where organization_id=p_org and trip_id=p_trip and status='active') or exists(select 1 from public.trip_bookings a where a.organization_id=p_org and a.trip_id=p_trip and a.status='active' and not exists(select 1 from public.proof_of_delivery p where p.organization_id=p_org and p.trip_booking_id=a.id and p.status='verified'))) then raise exception 'Verified POD required for every active allocation'; end if;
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
-- A driver may inspect their own pending upload for cleanup before the metadata RPC completes.
create policy driver_evidence_pending_read on storage.objects for select to authenticated using(bucket_id='driver-evidence' and not exists(select 1 from public.trip_expenses where receipt_path=name) and not exists(select 1 from public.proof_of_delivery where image_path=name) and exists(
 select 1 from public.trips t where t.organization_id::text=split_part(name,'/',1) and t.id::text=split_part(name,'/',2) and public.is_assigned_driver(t.organization_id,t.id)
));
