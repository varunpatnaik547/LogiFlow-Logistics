-- Phase 8 in-app notification foundation. No external delivery is enabled.
create table public.notification_preferences (
 organization_id uuid not null, user_id uuid not null, kind text not null check(kind in ('trip_status')),
 enabled boolean not null default true, updated_at timestamptz not null default now(),
 primary key(organization_id,user_id,kind),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id) on delete restrict
);
create table public.notifications (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, user_id uuid not null,
 kind text not null check(kind in ('trip_status')), source_event_id uuid not null,
 title text not null check(length(title) between 1 and 160), body text not null check(length(body) between 1 and 500),
 target_path text not null check(target_path ~ '^/trips/[0-9a-f-]{36}$'),
 created_at timestamptz not null default now(), read_at timestamptz,
 unique(organization_id,user_id,source_event_id),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id) on delete restrict,
 foreign key(organization_id,source_event_id) references public.trip_events(organization_id,id) on delete restrict
);
create index notifications_inbox_idx on public.notifications(organization_id,user_id,created_at desc,id desc);
create index notifications_unread_idx on public.notifications(organization_id,user_id,created_at desc) where read_at is null;
alter table public.notification_preferences enable row level security;
alter table public.notifications enable row level security;
revoke all on public.notification_preferences,public.notifications from public,anon,authenticated;
grant select,insert,update(enabled,updated_at) on public.notification_preferences to authenticated;
grant select,update(read_at) on public.notifications to authenticated;
create policy notification_preferences_self on public.notification_preferences for all to authenticated
 using(user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=notification_preferences.organization_id and m.user_id=auth.uid() and m.status='active'))
 with check(user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=notification_preferences.organization_id and m.user_id=auth.uid() and m.status='active'));
create policy notifications_self_read on public.notifications for select to authenticated
 using(user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=notifications.organization_id and m.user_id=auth.uid() and m.status='active'));
create policy notifications_self_mark_read on public.notifications for update to authenticated
 using(user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=notifications.organization_id and m.user_id=auth.uid() and m.status='active'))
 with check(user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=notifications.organization_id and m.user_id=auth.uid() and m.status='active'));

create function public.enqueue_trip_status_notifications() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
 insert into public.notifications(organization_id,user_id,kind,source_event_id,title,body,target_path)
 select new.organization_id,m.user_id,'trip_status',new.id,'Trip status updated',
  'Trip status changed to '||replace(new.to_status,'_',' '),'/trips/'||new.trip_id::text
 from public.organization_members m
 left join public.notification_preferences p on p.organization_id=m.organization_id and p.user_id=m.user_id and p.kind='trip_status'
 where m.organization_id=new.organization_id and m.status='active'
  and m.role in ('owner','operations_manager','booking_executive')
  and m.user_id<>new.actor_id and coalesce(p.enabled,true)
 on conflict(organization_id,user_id,source_event_id) do nothing;
 return new;
end $$;
revoke all on function public.enqueue_trip_status_notifications() from public,anon,authenticated;
create trigger trip_status_notifications after insert on public.trip_events
 for each row execute function public.enqueue_trip_status_notifications();
