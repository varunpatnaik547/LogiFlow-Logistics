-- Phase 8 durable in-app notification outbox. No external delivery.
create extension if not exists pg_cron;

create table public.notification_jobs (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 user_id uuid not null,
 source_event_id uuid not null,
 status text not null default 'pending' check(status in ('pending','retry','delivered','suppressed','failed')),
 attempts integer not null default 0 check(attempts between 0 and 5),
 next_attempt_at timestamptz not null default now(),
 delivered_at timestamptz,
 last_error text,
 created_at timestamptz not null default now(),
 unique(organization_id,user_id,source_event_id),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id) on delete restrict,
 foreign key(organization_id,source_event_id) references public.trip_events(organization_id,id) on delete restrict
);
create index notification_jobs_due_idx on public.notification_jobs(next_attempt_at,id) where status in ('pending','retry');
alter table public.notification_jobs enable row level security;
revoke all on public.notification_jobs from public,anon,authenticated;

create function public.process_notification_jobs(p_limit integer default 100) returns integer
language plpgsql security definer set search_path=pg_catalog as $$
declare j public.notification_jobs; e public.trip_events; v_processed integer:=0;
begin
 if p_limit is null or p_limit<1 or p_limit>500 then raise exception 'Invalid batch size'; end if;
 for j in select * from public.notification_jobs where status in ('pending','retry') and next_attempt_at<=now()
  order by next_attempt_at,id for update skip locked limit p_limit loop
  begin
   select * into e from public.trip_events where organization_id=j.organization_id and id=j.source_event_id;
   if not found then raise exception 'Source event missing'; end if;
   if not exists(select 1 from public.organization_members m
     left join public.notification_preferences p on p.organization_id=m.organization_id and p.user_id=m.user_id and p.kind='trip_status'
     where m.organization_id=j.organization_id and m.user_id=j.user_id and m.status='active'
     and m.role in ('owner','operations_manager','booking_executive') and m.user_id<>e.actor_id and coalesce(p.enabled,true)) then
    update public.notification_jobs set status='suppressed',attempts=attempts+1,last_error=null where id=j.id;
   else
    insert into public.notifications(organization_id,user_id,kind,source_event_id,title,body,target_path)
    values(j.organization_id,j.user_id,'trip_status',j.source_event_id,'Trip status updated',
     'Trip status changed to '||replace(e.to_status,'_',' '),'/trips/'||e.trip_id::text)
    on conflict(organization_id,user_id,source_event_id) do nothing;
    update public.notification_jobs set status='delivered',attempts=attempts+1,delivered_at=now(),last_error=null where id=j.id;
   end if;
  exception when others then
   update public.notification_jobs set attempts=attempts+1,
    status=case when attempts+1>=5 then 'failed' else 'retry' end,
    next_attempt_at=now()+make_interval(secs=>least(3600,30*power(2,attempts)::integer)),
    last_error=left(sqlerrm,300) where id=j.id;
  end;
  v_processed:=v_processed+1;
 end loop;
 return v_processed;
end $$;
revoke all on function public.process_notification_jobs(integer) from public,anon,authenticated;

create or replace function public.enqueue_trip_status_notifications() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if new.from_status is not distinct from new.to_status then return new; end if;
 insert into public.notification_jobs(organization_id,user_id,source_event_id)
 select new.organization_id,m.user_id,new.id from public.organization_members m
 where m.organization_id=new.organization_id and m.status='active'
  and m.role in ('owner','operations_manager','booking_executive') and m.user_id<>new.actor_id
 on conflict(organization_id,user_id,source_event_id) do nothing;
 perform public.process_notification_jobs(100);
 return new;
end $$;
revoke all on function public.enqueue_trip_status_notifications() from public,anon,authenticated;

select cron.schedule('logiflow_notification_jobs', '* * * * *', 'select public.process_notification_jobs(100)');
