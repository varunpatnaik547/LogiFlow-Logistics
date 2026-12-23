begin;
do $$
declare d public.gps_devices; k uuid:=gen_random_uuid(); t timestamptz:=date_trunc('second',now()); v_foreign_vehicle uuid;
 v_outcome text; v_id uuid; v_count integer; v_attempts integer;
begin
 select * into d from public.gps_devices where device_reference='PHASE8_SYNTHETIC_A' limit 1;
 if d.id is null then raise exception 'Synthetic mapping fixture required'; end if;
 select q.outcome,q.event_id into v_outcome,v_id from public.ingest_gps_event(d.organization_id,d.id,k,21.251400,81.629600,t) q;
 if v_outcome<>'accepted' or v_id is null then raise exception 'Valid synthetic event rejected'; end if;
 select q.outcome into v_outcome from public.ingest_gps_event(d.organization_id,d.id,k,21.251400,81.629600,t) q;
 if v_outcome<>'duplicate' then raise exception 'Identical replay not detected'; end if;
 select q.outcome into v_outcome from public.ingest_gps_event(d.organization_id,d.id,k,21.252000,81.629600,t) q;
 if v_outcome<>'rejected' then raise exception 'Conflicting replay accepted'; end if;
 select q.outcome into v_outcome from public.ingest_gps_event(d.organization_id,d.id,gen_random_uuid(),91,81.629600,t) q;
 if v_outcome<>'rejected' then raise exception 'Invalid latitude accepted'; end if;
 select q.outcome into v_outcome from public.ingest_gps_event(d.organization_id,d.id,gen_random_uuid(),21.25,-181,t) q;
 if v_outcome<>'rejected' then raise exception 'Invalid longitude accepted'; end if;
 select q.outcome into v_outcome from public.ingest_gps_event(d.organization_id,d.id,gen_random_uuid(),21.25,81.63,now()+interval '6 minutes') q;
 if v_outcome<>'rejected' then raise exception 'Future timestamp accepted'; end if;
 select q.outcome into v_outcome from public.ingest_gps_event(d.organization_id,d.id,gen_random_uuid(),21.25,81.63,now()-interval '25 hours') q;
 if v_outcome<>'rejected' then raise exception 'Stale timestamp accepted'; end if;
 select q.outcome into v_outcome from public.ingest_gps_event(d.organization_id,gen_random_uuid(),gen_random_uuid(),21.25,81.63,t) q;
 if v_outcome<>'rejected' then raise exception 'Unmapped device accepted'; end if;
 select count(*) into v_count from public.gps_ingestion_events where organization_id=d.organization_id and device_id=d.id and event_key=k;
 if v_count<>1 or not exists(select 1 from public.gps_ingestion_events where id=v_id and organization_id=d.organization_id and vehicle_id=d.vehicle_id) then
  raise exception 'Deduplication or tenant vehicle mapping failed'; end if;
 select count(*) into v_attempts from public.gps_ingestion_attempts where organization_id=d.organization_id and event_key=k;
 if v_attempts<>3 then raise exception 'Replay attempts were not audited'; end if;
 select id into v_foreign_vehicle from public.vehicles where organization_id<>d.organization_id limit 1;
 if v_foreign_vehicle is null then raise exception 'Independent vehicle fixture required'; end if;
 begin
  insert into public.gps_devices(organization_id,vehicle_id,device_reference,created_by)
  values(d.organization_id,v_foreign_vehicle,'PHASE8_CROSS_TENANT',d.created_by);
  raise exception 'Cross-tenant device mapping accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into public.gps_ingestion_events(organization_id,device_id,vehicle_id,event_key,latitude,longitude,observed_at)
  values(d.organization_id,d.id,v_foreign_vehicle,gen_random_uuid(),21.25,81.63,t);
  raise exception 'Cross-tenant GPS event accepted';
 exception when foreign_key_violation then null; end;
 raise notice 'PASS synthetic GPS validation, replay, mapping and audit history';
end $$;
rollback;
