-- Phase 8.5 synthetic-only e-way bill workflow. No government or provider calls.
create table public.eway_bill_records (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 booking_id uuid not null, lr_id uuid not null, trip_id uuid not null,
 document_number text not null check(document_number ~ '^[A-Za-z0-9/-]{3,40}$'),
 document_date date not null, transport_mode text not null default 'road' check(transport_mode='road'),
 vehicle_number text not null check(vehicle_number ~ '^[A-Za-z0-9 -]{5,20}$'),
 distance_km numeric(8,2) not null check(distance_km>0 and distance_km<=5000),
 status text not null default 'draft' check(status in ('draft','generation_pending','generation_failed','generated','cancellation_pending','cancellation_failed','cancelled','extension_pending','extension_failed')),
 synthetic_only boolean not null default true check(synthetic_only),
 synthetic_reference text check(synthetic_reference is null or synthetic_reference ~ '^TEST-EWB-[A-Z0-9-]{6,32}$'),
 valid_until timestamptz, requested_valid_until timestamptz,
 create_key uuid not null, pending_key uuid,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,lr_id), unique(organization_id,create_key),
 foreign key(organization_id,booking_id) references public.bookings(organization_id,id) on delete restrict,
 foreign key(organization_id,lr_id) references public.lorry_receipts(organization_id,id) on delete restrict,
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 check((status in ('generated','cancellation_pending','cancellation_failed','cancelled','extension_pending','extension_failed') and synthetic_reference is not null and valid_until is not null)
  or status in ('draft','generation_pending','generation_failed'))
);
create index eway_bill_records_org_status_idx on public.eway_bill_records(organization_id,status,created_at desc);
create table public.eway_bill_events (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, record_id uuid not null,
 action text not null check(action in ('draft_created','generation_requested','generation_result','cancellation_requested','cancellation_result','extension_requested','extension_result')),
 request_key uuid not null, outcome text not null check(outcome in ('requested','success','failure')),
 from_status text, to_status text not null,
 synthetic_reference text, valid_until timestamptz,
 actor_id uuid references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,record_id,action,request_key),
 foreign key(organization_id,record_id) references public.eway_bill_records(organization_id,id) on delete restrict
);
create index eway_bill_events_record_idx on public.eway_bill_events(organization_id,record_id,created_at);
alter table public.eway_bill_records enable row level security;
alter table public.eway_bill_events enable row level security;
revoke all on public.eway_bill_records,public.eway_bill_events from public,anon,authenticated;
grant select on public.eway_bill_records,public.eway_bill_events to authenticated;
create policy eway_records_staff_read on public.eway_bill_records for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
create policy eway_events_staff_read on public.eway_bill_events for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));

create function public.create_synthetic_eway_draft(p_org uuid,p_booking uuid,p_lr uuid,p_trip uuid,p_document text,p_date date,p_vehicle text,p_distance numeric,p_key uuid) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare v_lr public.lorry_receipts; v_allocation public.trip_bookings; v_existing public.eway_bill_records; v_id uuid;
begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_existing from public.eway_bill_records where organization_id=p_org and create_key=p_key;
 if found then
  if v_existing.booking_id<>p_booking or v_existing.lr_id<>p_lr or v_existing.trip_id<>p_trip or v_existing.document_number<>p_document
   or v_existing.document_date<>p_date or v_existing.vehicle_number<>p_vehicle or v_existing.distance_km<>p_distance then raise exception 'Idempotency key conflict'; end if;
  return v_existing.id;
 end if;
 if p_key is null or p_document is null or p_document !~ '^[A-Za-z0-9/-]{3,40}$'
  or p_date is null or p_date<current_date-30 or p_date>current_date+1
  or p_vehicle is null or p_vehicle !~ '^[A-Za-z0-9 -]{5,20}$'
  or p_distance is null or p_distance<=0 or p_distance>5000 then raise exception 'Invalid document or transport data'; end if;
 select * into v_lr from public.lorry_receipts where organization_id=p_org and id=p_lr and status='issued';
 if not found then raise exception 'Issued LR required'; end if;
 select * into v_allocation from public.trip_bookings where organization_id=p_org and id=v_lr.trip_booking_id;
 if not found or v_allocation.booking_id<>p_booking or v_allocation.trip_id<>p_trip
  or not exists(select 1 from public.trips where organization_id=p_org and id=p_trip and status<>'cancelled') then raise exception 'Booking, LR and trip mismatch'; end if;
 if upper(replace(trim(p_vehicle),' ',''))<>upper(replace(trim(v_lr.vehicle_number),' ','')) then raise exception 'Vehicle number mismatch'; end if;
 insert into public.eway_bill_records(organization_id,booking_id,lr_id,trip_id,document_number,document_date,vehicle_number,distance_km,create_key,created_by)
 values(p_org,p_booking,p_lr,p_trip,p_document,p_date,p_vehicle,p_distance,p_key,auth.uid()) returning id into v_id;
 insert into public.eway_bill_events(organization_id,record_id,action,request_key,outcome,to_status,actor_id)
 values(p_org,v_id,'draft_created',p_key,'success','draft',auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 values(p_org,auth.uid(),'eway.synthetic_draft_created','eway_bill',v_id);
 return v_id;
end $$;
revoke all on function public.create_synthetic_eway_draft(uuid,uuid,uuid,uuid,text,date,text,numeric,uuid) from public,anon;
grant execute on function public.create_synthetic_eway_draft(uuid,uuid,uuid,uuid,text,date,text,numeric,uuid) to authenticated;

create function public.request_synthetic_eway_action(p_org uuid,p_record uuid,p_action text,p_key uuid,p_extend_until timestamptz default null) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare r public.eway_bill_records; v_existing public.eway_bill_events; v_next text; v_event_action text;
begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if p_key is null or p_action not in ('generate','cancel','extend') then raise exception 'Invalid action'; end if;
 select * into r from public.eway_bill_records where organization_id=p_org and id=p_record for update;
 if not found then raise exception 'E-way draft unavailable'; end if;
 v_event_action:=case p_action when 'generate' then 'generation_requested' when 'cancel' then 'cancellation_requested' else 'extension_requested' end;
 select * into v_existing from public.eway_bill_events where organization_id=p_org and record_id=p_record and request_key=p_key and action=v_event_action;
 if found then
  if p_action='extend' and r.requested_valid_until is distinct from p_extend_until and r.pending_key=p_key then raise exception 'Idempotency key conflict'; end if;
  return r.id;
 end if;
 if exists(select 1 from public.eway_bill_events where organization_id=p_org and record_id=p_record and request_key=p_key) then raise exception 'Idempotency key conflict'; end if;
 if p_action='generate' and r.status in ('draft','generation_failed') then v_next:='generation_pending';
 elsif p_action='cancel' and r.status in ('generated','cancellation_failed','extension_failed') then v_next:='cancellation_pending';
 elsif p_action='extend' and r.status in ('generated','extension_failed') and p_extend_until>r.valid_until
  and p_extend_until<=r.valid_until+interval '30 days' then v_next:='extension_pending';
 else raise exception 'Invalid e-way lifecycle transition'; end if;
 update public.eway_bill_records set status=v_next,pending_key=p_key,
  requested_valid_until=case when p_action='extend' then p_extend_until else null end,updated_at=now() where id=r.id;
 insert into public.eway_bill_events(organization_id,record_id,action,request_key,outcome,from_status,to_status,actor_id)
 values(p_org,r.id,v_event_action,p_key,'requested',r.status,v_next,auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 values(p_org,auth.uid(),'eway.synthetic_'||p_action||'_requested','eway_bill',r.id);
 return r.id;
end $$;
revoke all on function public.request_synthetic_eway_action(uuid,uuid,text,uuid,timestamptz) from public,anon;
grant execute on function public.request_synthetic_eway_action(uuid,uuid,text,uuid,timestamptz) to authenticated;

-- Database-owner-only mock result. No provider reference outside TEST-EWB namespace.
create function public.apply_synthetic_eway_result(p_org uuid,p_record uuid,p_action text,p_key uuid,p_success boolean,p_reference text default null,p_valid_until timestamptz default null) returns text
language plpgsql security definer set search_path=pg_catalog as $$
declare r public.eway_bill_records; v_existing public.eway_bill_events; v_event_action text; v_pending text; v_next text;
begin
 if p_action not in ('generate','cancel','extend') or p_key is null or p_success is null then raise exception 'Invalid mock result'; end if;
 v_event_action:=case p_action when 'generate' then 'generation_result' when 'cancel' then 'cancellation_result' else 'extension_result' end;
 select * into r from public.eway_bill_records where organization_id=p_org and id=p_record for update;
 if not found then raise exception 'Record unavailable'; end if;
 select * into v_existing from public.eway_bill_events where organization_id=p_org and record_id=p_record and action=v_event_action and request_key=p_key;
 if found then
  if v_existing.outcome<>(case when p_success then 'success' else 'failure' end)
   or v_existing.synthetic_reference is distinct from p_reference or v_existing.valid_until is distinct from p_valid_until then raise exception 'Mock result conflict'; end if;
  return v_existing.to_status;
 end if;
 v_pending:=case p_action when 'generate' then 'generation_pending' when 'cancel' then 'cancellation_pending' else 'extension_pending' end;
 if r.status<>v_pending or r.pending_key is distinct from p_key then raise exception 'No matching pending request'; end if;
 if p_success and p_action='generate' and (p_reference is null or p_reference !~ '^TEST-EWB-[A-Z0-9-]{6,32}$'
  or p_valid_until is null or p_valid_until<=now() or p_valid_until>now()+interval '30 days') then raise exception 'Invalid synthetic generation response'; end if;
 if p_success and p_action='extend' and (p_valid_until is distinct from r.requested_valid_until
  or p_valid_until<=r.valid_until or p_valid_until>r.valid_until+interval '30 days') then raise exception 'Invalid synthetic extension response'; end if;
 if p_action<>'generate' and p_reference is not null then raise exception 'Unexpected synthetic reference'; end if;
 if p_action='cancel' and p_valid_until is not null then raise exception 'Unexpected validity'; end if;
 if not p_success and (p_reference is not null or p_valid_until is not null) then raise exception 'Unexpected failure payload'; end if;
 v_next:=case when p_success then case p_action when 'generate' then 'generated' when 'cancel' then 'cancelled' else 'generated' end
  else case p_action when 'generate' then 'generation_failed' when 'cancel' then 'cancellation_failed' else 'extension_failed' end end;
 update public.eway_bill_records set status=v_next,
  synthetic_reference=case when p_action='generate' and p_success then p_reference else synthetic_reference end,
  valid_until=case when p_action in ('generate','extend') and p_success then p_valid_until else valid_until end,
  updated_at=now() where id=r.id;
 insert into public.eway_bill_events(organization_id,record_id,action,request_key,outcome,from_status,to_status,synthetic_reference,valid_until)
 values(p_org,r.id,v_event_action,p_key,case when p_success then 'success' else 'failure' end,r.status,v_next,p_reference,p_valid_until);
 return v_next;
end $$;
revoke all on function public.apply_synthetic_eway_result(uuid,uuid,text,uuid,boolean,text,timestamptz) from public,anon,authenticated;
