-- Phase 7 foundation: immutable plan catalog and tenant-owned trial subscriptions.
-- Prices are integer paise. Payment activation is deliberately absent until a
-- verified Razorpay webhook and platform audit workflow are installed.
create table public.saas_plans (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,31}$'),
  name text not null,
  monthly_price_paise bigint not null check (monthly_price_paise >= 0),
  max_members integer not null check (max_members > 0),
  max_vehicles integer not null check (max_vehicles > 0),
  max_monthly_bookings integer not null check (max_monthly_bookings > 0),
  active boolean not null default true
);
insert into public.saas_plans(code,name,monthly_price_paise,max_members,max_vehicles,max_monthly_bookings)
values ('trial','Trial',0,5,10,100);

create table public.organization_subscriptions (
  organization_id uuid primary key references public.organizations(id) on delete restrict,
  plan_code text not null references public.saas_plans(code),
  status text not null check(status in ('trialing','active','past_due','canceled','expired')),
  period_starts_at timestamptz not null,
  period_ends_at timestamptz not null,
  provider text check(provider is null or provider='razorpay'),
  provider_subscription_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(period_ends_at > period_starts_at),
  check ((provider is null and provider_subscription_id is null) or (provider='razorpay' and provider_subscription_id is not null)),
  check(status <> 'active' or provider_subscription_id is not null)
);
create index organization_subscriptions_status_period_idx on public.organization_subscriptions(status,period_ends_at);
create trigger organization_subscriptions_touch before update on public.organization_subscriptions
for each row execute function public.touch_updated_at();

create function public.provision_trial_subscription() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  insert into public.organization_subscriptions(organization_id,plan_code,status,period_starts_at,period_ends_at)
  values(new.id,'trial','trialing',new.created_at,new.trial_ends_at);
  return new;
end $$;
revoke all on function public.provision_trial_subscription() from public, anon, authenticated;
create trigger organizations_provision_trial after insert on public.organizations
for each row execute function public.provision_trial_subscription();
insert into public.organization_subscriptions(organization_id,plan_code,status,period_starts_at,period_ends_at)
select id,'trial','trialing',created_at,trial_ends_at from public.organizations
on conflict (organization_id) do nothing;

alter table public.saas_plans enable row level security;
alter table public.organization_subscriptions enable row level security;
revoke all on public.saas_plans, public.organization_subscriptions from public, anon, authenticated;
grant select on public.saas_plans to authenticated;
grant select on public.organization_subscriptions to authenticated;
create policy saas_plans_read on public.saas_plans for select to authenticated using(active);
create policy organization_subscriptions_owner_read on public.organization_subscriptions
for select to authenticated using(public.has_org_role(organization_id,array['owner']::public.member_role[]));

create function public.organization_entitlements(p_organization_id uuid)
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
    (s.status in ('trialing','active') and s.period_ends_at>now())
  from public.organization_subscriptions s join public.saas_plans p on p.code=s.plan_code
  where s.organization_id=p_organization_id;
end $$;
revoke all on function public.organization_entitlements(uuid) from public, anon;
grant execute on function public.organization_entitlements(uuid) to authenticated;
