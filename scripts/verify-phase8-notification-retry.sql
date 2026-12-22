begin;
create function pg_temp.phase8_force_notification_failure() returns trigger language plpgsql as $$
begin
 if new.title='Trip status updated' then raise exception 'Phase 8 transient delivery test'; end if;
 return new;
end $$;
create trigger phase8_force_notification_failure before insert on public.notifications
 for each row execute function pg_temp.phase8_force_notification_failure();
do $$
declare v_job public.notification_jobs; v_count integer;
begin
 select j.* into v_job from public.notification_jobs j
 join public.trip_events e on e.organization_id=j.organization_id and e.id=j.source_event_id
 where j.status='delivered' and e.to_status='in_transit' and e.notes='Phase 8 queue delivery test'
 order by j.created_at desc limit 1;
 if v_job.id is null then raise exception 'Real transition delivery fixture required'; end if;
 update public.notification_jobs set status='retry',attempts=0,next_attempt_at=now(),delivered_at=null where id=v_job.id;
 perform public.process_notification_jobs(500);
 select * into v_job from public.notification_jobs where id=v_job.id;
 if v_job.status<>'retry' or v_job.attempts<>1 or v_job.last_error not like '%Phase 8 transient delivery test%' then
  raise exception 'Transient failure was not retained for retry';
 end if;
 execute 'drop trigger phase8_force_notification_failure on public.notifications';
 update public.notification_jobs set next_attempt_at=now() where id=v_job.id;
 perform public.process_notification_jobs(500);
 select * into v_job from public.notification_jobs where id=v_job.id;
 select count(*) into v_count from public.notifications
  where organization_id=v_job.organization_id and user_id=v_job.user_id and source_event_id=v_job.source_event_id;
 if v_job.status<>'delivered' or v_job.attempts<>2 or v_count<>1 then
  raise exception 'Retry or duplicate suppression failed';
 end if;
 raise notice 'PASS retry and duplicate suppression';
end $$;
rollback;
