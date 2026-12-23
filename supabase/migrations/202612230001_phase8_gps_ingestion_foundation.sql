-- Phase 8.3: provider-independent GPS foundation. No network endpoint or provider is enabled.
create table public.gps_devices (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,
 vehicle_id uuid not null, device_reference text not null check(device_reference ~ '^[A-Za-z0-9_-]{8,80}$'),
 status text not null default 'active' check(status in ('active','disabled')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,device_reference),
 foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id) on delete restrict
);
create index gps_devices_vehicle_idx on public.gps_devices(organization_id,vehicle_id);
create table public.gps_ingestion_events (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, device_id uuid not null,
 vehicle_id uuid not null, event_key uuid not null,
 latitude numeric(9,6) not null check(latitude between -90 and 90),
 longitude numeric(9,6) not null check(longitude between -180 and 180),
 observed_at timestamptz not null, received_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,device_id,event_key),
 foreign key(organization_id,device_id) references public.gps_devices(organization_id,id) on delete restrict,
 foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id) on delete restrict
);
create index gps_ingestion_events_vehicle_time_idx on public.gps_ingestion_events(organization_id,vehicle_id,observed_at desc);
create table public.gps_ingestion_attempts (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 device_id uuid, event_key uuid, outcome text not null check(outcome in ('accepted','duplicate','rejected')),
 reason text not null check(length(reason) between 2 and 80), created_at timestamptz not null default now(),
 foreign key(organization_id,device_id) references public.gps_devices(organization_id,id) on delete restrict
);
create index gps_ingestion_attempts_org_time_idx on public.gps_ingestion_attempts(organization_id,created_at desc);
alter table public.gps_devices enable row level security;
alter table public.gps_ingestion_events enable row level security;
alter table public.gps_ingestion_attempts enable row level security;
revoke all on public.gps_devices,public.gps_ingestion_events,public.gps_ingestion_attempts from public,anon,authenticated;
grant select on public.gps_devices,public.gps_ingestion_events,public.gps_ingestion_attempts to authenticated;
create policy gps_devices_manager_read on public.gps_devices for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]));
create policy gps_events_manager_read on public.gps_ingestion_events for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]));
create policy gps_attempts_manager_read on public.gps_ingestion_attempts for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]));

create function public.map_gps_device(p_org uuid,p_vehicle uuid,p_reference text) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare v_id uuid;
begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if p_reference is null or p_reference !~ '^[A-Za-z0-9_-]{8,80}$' then raise exception 'Invalid device reference'; end if;
 if not exists(select 1 from public.vehicles where organization_id=p_org and id=p_vehicle and status<>'inactive') then raise exception 'Active vehicle required'; end if;
 insert into public.gps_devices(organization_id,vehicle_id,device_reference,created_by)
 values(p_org,p_vehicle,p_reference,auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 values(p_org,auth.uid(),'gps.device_mapped','gps_device',v_id);
 return v_id;
end $$;
revoke all on function public.map_gps_device(uuid,uuid,text) from public,anon;
grant execute on function public.map_gps_device(uuid,uuid,text) to authenticated;

-- Invocable only by database-owner processes. A future approved adapter must authenticate
-- its provider before calling this function; there is deliberately no HTTP route.
create function public.ingest_gps_event(p_org uuid,p_device uuid,p_key uuid,p_lat numeric,p_lng numeric,p_observed timestamptz)
returns table(outcome text,event_id uuid) language plpgsql security definer set search_path=pg_catalog as $$
declare v_device public.gps_devices; v_existing public.gps_ingestion_events; v_id uuid; v_reason text;
begin
 select * into v_device from public.gps_devices where organization_id=p_org and id=p_device;
 if not found then v_reason:='device_not_mapped';
 elsif v_device.status<>'active' then v_reason:='device_disabled';
 elsif p_key is null then v_reason:='missing_event_key';
 elsif p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then v_reason:='invalid_coordinates';
 elsif p_observed is null or p_observed>now()+interval '5 minutes' or p_observed<now()-interval '24 hours' then v_reason:='invalid_timestamp';
 end if;
 if v_reason is not null then
  insert into public.gps_ingestion_attempts(organization_id,device_id,event_key,outcome,reason)
  values(p_org,case when v_device.id is not null then v_device.id else null end,p_key,'rejected',v_reason);
  return query select 'rejected'::text,null::uuid; return;
 end if;
 select * into v_existing from public.gps_ingestion_events
  where organization_id=p_org and device_id=p_device and event_key=p_key;
 if found then
  if v_existing.latitude is distinct from p_lat or v_existing.longitude is distinct from p_lng
    or v_existing.observed_at is distinct from p_observed then
   insert into public.gps_ingestion_attempts(organization_id,device_id,event_key,outcome,reason)
   values(p_org,p_device,p_key,'rejected','replay_payload_conflict');
   return query select 'rejected'::text,null::uuid; return;
  end if;
  insert into public.gps_ingestion_attempts(organization_id,device_id,event_key,outcome,reason)
  values(p_org,p_device,p_key,'duplicate','same_event');
  return query select 'duplicate'::text,v_existing.id; return;
 end if;
 insert into public.gps_ingestion_events(organization_id,device_id,vehicle_id,event_key,latitude,longitude,observed_at)
 values(p_org,p_device,v_device.vehicle_id,p_key,p_lat,p_lng,p_observed)
 on conflict(organization_id,device_id,event_key) do nothing returning id into v_id;
 if v_id is null then
  select * into v_existing from public.gps_ingestion_events where organization_id=p_org and device_id=p_device and event_key=p_key;
  if v_existing.latitude is distinct from p_lat or v_existing.longitude is distinct from p_lng
    or v_existing.observed_at is distinct from p_observed then
   insert into public.gps_ingestion_attempts(organization_id,device_id,event_key,outcome,reason)
   values(p_org,p_device,p_key,'rejected','replay_payload_conflict');
   return query select 'rejected'::text,null::uuid; return;
  end if;
  insert into public.gps_ingestion_attempts(organization_id,device_id,event_key,outcome,reason)
  values(p_org,p_device,p_key,'duplicate','same_event');
  return query select 'duplicate'::text,v_existing.id; return;
 end if;
 insert into public.gps_ingestion_attempts(organization_id,device_id,event_key,outcome,reason)
 values(p_org,p_device,p_key,'accepted','validated');
 return query select 'accepted'::text,v_id;
end $$;
revoke all on function public.ingest_gps_event(uuid,uuid,uuid,numeric,numeric,timestamptz) from public,anon,authenticated;
