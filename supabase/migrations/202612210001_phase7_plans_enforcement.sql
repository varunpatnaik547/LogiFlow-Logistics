-- Approved monthly INR prices, expressed in integer paise.
insert into public.saas_plans(code,name,monthly_price_paise,max_members,max_vehicles,max_monthly_bookings)
values ('starter','Starter',99900,5,15,250),('growth','Growth',249900,15,50,1000),('pro','Pro',499900,30,150,5000)
on conflict(code) do update set name=excluded.name,monthly_price_paise=excluded.monthly_price_paise,
max_members=excluded.max_members,max_vehicles=excluded.max_vehicles,max_monthly_bookings=excluded.max_monthly_bookings,active=true;

alter table public.organization_subscriptions
 add column grace_ends_at timestamptz,
 add column cancel_at_period_end boolean not null default false;
alter table public.organization_subscriptions add constraint subscription_grace_after_period
 check(grace_ends_at is null or grace_ends_at>=period_ends_at);

-- The caller's transaction locks this one row before counting usage. All three
-- write paths use the same lock, so simultaneous inserts cannot oversubscribe.
create function public.assert_subscription_capacity(p_org uuid,p_dimension text) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare s public.organization_subscriptions; p public.saas_plans; v_count bigint; v_limit integer;
begin
 select * into s from public.organization_subscriptions where organization_id=p_org for update;
 if not found then raise exception 'Subscription required' using errcode='P0001'; end if;
 if not ((s.status in ('trialing','active') and s.period_ends_at>now())
   or (s.status='past_due' and s.grace_ends_at>now())) then
   raise exception 'Subscription inactive or expired' using errcode='P0001';
 end if;
 select * into p from public.saas_plans where code=s.plan_code and active;
 if not found then raise exception 'Plan unavailable' using errcode='P0001'; end if;
 case p_dimension
  when 'members' then
   select count(*) into v_count from public.organization_members where organization_id=p_org and status='active';
   v_limit:=p.max_members;
  when 'vehicles' then
   select count(*) into v_count from public.vehicles where organization_id=p_org and status<>'inactive';
   v_limit:=p.max_vehicles;
  when 'bookings' then
   select count(*) into v_count from public.bookings where organization_id=p_org
     and created_at>=date_trunc('month',now()) and created_at<date_trunc('month',now())+interval '1 month';
   v_limit:=p.max_monthly_bookings;
  else raise exception 'Invalid entitlement dimension' using errcode='22023';
 end case;
 if v_count>=v_limit then raise exception '% limit reached (% of %)',p_dimension,v_count,v_limit using errcode='P0001'; end if;
end $$;
revoke all on function public.assert_subscription_capacity(uuid,text) from public,anon,authenticated;

create function public.enforce_member_capacity() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if new.status='active' and (tg_op='INSERT' or old.status<>'active') then
  perform public.assert_subscription_capacity(new.organization_id,'members');
 end if;
 return new;
end $$;
create function public.enforce_vehicle_capacity() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if new.status<>'inactive' and (tg_op='INSERT' or old.status='inactive') then
  perform public.assert_subscription_capacity(new.organization_id,'vehicles');
 end if;
 return new;
end $$;
create function public.enforce_booking_capacity() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform public.assert_subscription_capacity(new.organization_id,'bookings');
 return new;
end $$;
revoke all on function public.enforce_member_capacity(),public.enforce_vehicle_capacity(),public.enforce_booking_capacity() from public,anon,authenticated;
create trigger members_subscription_capacity before insert or update of status on public.organization_members
for each row execute function public.enforce_member_capacity();
create trigger vehicles_subscription_capacity before insert or update of status on public.vehicles
for each row execute function public.enforce_vehicle_capacity();
create trigger bookings_subscription_capacity before insert on public.bookings
for each row execute function public.enforce_booking_capacity();

-- Plan changes cannot be used to evade limits by another authenticated tenant.
-- Only audited platform administration and a future verified payment handler may
-- update subscription state; authenticated roles retain read-only grants.
create table public.subscription_history (
 id bigint generated always as identity primary key,
 organization_id uuid not null references public.organizations(id) on delete restrict,
 actor_id uuid references auth.users(id),
 event_type text not null,
 old_plan_code text,
 new_plan_code text,
 old_status text,
 new_status text,
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index subscription_history_org_created_idx on public.subscription_history(organization_id,created_at desc);
alter table public.subscription_history enable row level security;
revoke all on public.subscription_history from public,anon,authenticated;
grant select on public.subscription_history to authenticated;
create policy subscription_history_owner_read on public.subscription_history for select to authenticated
using(public.has_org_role(organization_id,array['owner']::public.member_role[]));

create or replace function public.organization_entitlements(p_organization_id uuid)
returns table(plan_code text,subscription_status text,period_ends_at timestamptz,
 max_members integer,max_vehicles integer,max_monthly_bookings integer,
 current_members bigint,current_vehicles bigint,current_monthly_bookings bigint,can_create boolean)
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not public.has_org_role(p_organization_id,array['owner']::public.member_role[]) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 return query
 select s.plan_code,s.status,s.period_ends_at,p.max_members,p.max_vehicles,p.max_monthly_bookings,
  (select count(*) from public.organization_members m where m.organization_id=p_organization_id and m.status='active'),
  (select count(*) from public.vehicles v where v.organization_id=p_organization_id and v.status<>'inactive'),
  (select count(*) from public.bookings b where b.organization_id=p_organization_id and b.created_at>=date_trunc('month',now()) and b.created_at<date_trunc('month',now())+interval '1 month'),
  ((s.status in ('trialing','active') and s.period_ends_at>now()) or (s.status='past_due' and s.grace_ends_at>now()))
 from public.organization_subscriptions s join public.saas_plans p on p.code=s.plan_code
 where s.organization_id=p_organization_id;
end $$;
