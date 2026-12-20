-- Platform control plane. Assign initial administrators only through a reviewed
-- database operation; no application account can self-promote.
create table public.platform_admins (
 user_id uuid primary key references auth.users(id) on delete restrict,
 active boolean not null default true,
 granted_at timestamptz not null default now()
);
create table public.platform_audit_logs (
 id bigint generated always as identity primary key,
 actor_id uuid references auth.users(id),
 organization_id uuid references public.organizations(id),
 action text not null,
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index platform_audit_logs_created_idx on public.platform_audit_logs(created_at desc);
alter table public.platform_admins enable row level security;
alter table public.platform_audit_logs enable row level security;
revoke all on public.platform_admins,public.platform_audit_logs from public,anon,authenticated;

create function public.is_platform_admin() returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select exists(select 1 from public.platform_admins where user_id=(select auth.uid()) and active)
$$;
revoke all on function public.is_platform_admin() from public,anon;
grant execute on function public.is_platform_admin() to authenticated;

create function public.platform_subscription_summary(p_limit integer default 50,p_offset integer default 0)
returns table(organization_id uuid,organization_name text,organization_status public.organization_status,
 plan_code text,subscription_status text,period_ends_at timestamptz,grace_ends_at timestamptz,
 member_count bigint,vehicle_count bigint,monthly_booking_count bigint)
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not public.is_platform_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_limit not between 1 and 100 or p_offset not between 0 and 100000 then raise exception 'Invalid page' using errcode='22023'; end if;
 return query
 select o.id,o.name,o.status,s.plan_code,s.status,s.period_ends_at,s.grace_ends_at,
  (select count(*) from public.organization_members m where m.organization_id=o.id and m.status='active'),
  (select count(*) from public.vehicles v where v.organization_id=o.id and v.status<>'inactive'),
  (select count(*) from public.bookings b where b.organization_id=o.id and b.created_at>=date_trunc('month',now()) and b.created_at<date_trunc('month',now())+interval '1 month')
 from public.organizations o join public.organization_subscriptions s on s.organization_id=o.id
 order by o.created_at desc,o.id limit p_limit offset p_offset;
end $$;
revoke all on function public.platform_subscription_summary(integer,integer) from public,anon;
grant execute on function public.platform_subscription_summary(integer,integer) to authenticated;

create function public.platform_manage_subscription(p_org uuid,p_plan text,p_status text,
 p_period_end timestamptz,p_grace_end timestamptz,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare v_old public.organization_subscriptions; v_start timestamptz;
begin
 if not public.is_platform_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
 if length(trim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'Reason required' using errcode='22023'; end if;
 if p_status not in ('trialing','past_due','canceled','expired') then
  raise exception 'Paid activation requires verified provider event' using errcode='22023';
 end if;
 if not exists(select 1 from public.saas_plans where code=p_plan and active) then raise exception 'Invalid plan' using errcode='22023'; end if;
 select * into v_old from public.organization_subscriptions where organization_id=p_org for update;
 if not found then raise exception 'Subscription not found' using errcode='P0002'; end if;
 v_start:=v_old.period_starts_at;
 if p_period_end<=v_start or p_period_end>now()+interval '2 years' then raise exception 'Invalid period' using errcode='22023'; end if;
 if p_grace_end is not null and (p_grace_end<p_period_end or p_grace_end>p_period_end+interval '30 days') then raise exception 'Invalid grace' using errcode='22023'; end if;
 if p_status='past_due' and p_grace_end is null then raise exception 'Grace end required' using errcode='22023'; end if;
 update public.organization_subscriptions set plan_code=p_plan,status=p_status,period_ends_at=p_period_end,
  grace_ends_at=p_grace_end where organization_id=p_org;
 insert into public.subscription_history(organization_id,actor_id,event_type,old_plan_code,new_plan_code,old_status,new_status,details)
 values(p_org,auth.uid(),'platform.adjusted',v_old.plan_code,p_plan,v_old.status,p_status,jsonb_build_object('reason',trim(p_reason),'period_end',p_period_end,'grace_end',p_grace_end));
 insert into public.platform_audit_logs(actor_id,organization_id,action,details)
 values(auth.uid(),p_org,'subscription.adjusted',jsonb_build_object('old_plan',v_old.plan_code,'new_plan',p_plan,'old_status',v_old.status,'new_status',p_status,'reason',trim(p_reason)));
end $$;
revoke all on function public.platform_manage_subscription(uuid,text,text,timestamptz,timestamptz,text) from public,anon;
grant execute on function public.platform_manage_subscription(uuid,text,text,timestamptz,timestamptz,text) to authenticated;

create function public.platform_set_organization_status(p_org uuid,p_status public.organization_status,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare v_old public.organization_status;
begin
 if not public.is_platform_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_status not in ('active','suspended','trial') or length(trim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'Invalid status or reason' using errcode='22023'; end if;
 select status into v_old from public.organizations where id=p_org for update;
 if not found then raise exception 'Organization not found' using errcode='P0002'; end if;
 update public.organizations set status=p_status where id=p_org;
 insert into public.platform_audit_logs(actor_id,organization_id,action,details)
 values(auth.uid(),p_org,'organization.status_changed',jsonb_build_object('old_status',v_old,'new_status',p_status,'reason',trim(p_reason)));
end $$;
revoke all on function public.platform_set_organization_status(uuid,public.organization_status,text) from public,anon;
grant execute on function public.platform_set_organization_status(uuid,public.organization_status,text) to authenticated;

create table public.saas_billing_events (
 id bigint generated always as identity primary key,
 organization_id uuid not null references public.organizations(id) on delete restrict,
 plan_code text not null references public.saas_plans(code),
 provider text not null check(provider='razorpay'),
 provider_event_id text not null unique,
 event_type text not null check(event_type in ('payment.captured','payment.refunded')),
 amount_paise bigint not null check(amount_paise>0),
 currency text not null default 'INR' check(currency='INR'),
 occurred_at timestamptz not null,
 recorded_at timestamptz not null default now()
);
create index saas_billing_events_org_occurred_idx on public.saas_billing_events(organization_id,occurred_at desc);
alter table public.saas_billing_events enable row level security;
revoke all on public.saas_billing_events from public,anon,authenticated;
grant select on public.saas_billing_events to authenticated;
create policy saas_billing_events_owner_read on public.saas_billing_events for select to authenticated
using(public.has_org_role(organization_id,array['owner']::public.member_role[]));

create function public.platform_billing_report(p_month date)
returns table(plan_code text,active_subscriptions bigint,projected_mrr_paise bigint,
 captured_paise bigint,refunded_paise bigint)
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not public.is_platform_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_month is null or p_month<date '2020-01-01' or p_month>current_date+interval '1 year' then raise exception 'Invalid month' using errcode='22023'; end if;
 return query
 select p.code,
  (select count(*) from public.organization_subscriptions s where s.plan_code=p.code and s.status='active' and s.period_ends_at>now()),
  p.monthly_price_paise*(select count(*) from public.organization_subscriptions s where s.plan_code=p.code and s.status='active' and s.period_ends_at>now()),
  coalesce((select sum(e.amount_paise) from public.saas_billing_events e where e.plan_code=p.code and e.event_type='payment.captured' and e.occurred_at>=date_trunc('month',p_month::timestamp) and e.occurred_at<date_trunc('month',p_month::timestamp)+interval '1 month'),0)::bigint,
  coalesce((select sum(e.amount_paise) from public.saas_billing_events e where e.plan_code=p.code and e.event_type='payment.refunded' and e.occurred_at>=date_trunc('month',p_month::timestamp) and e.occurred_at<date_trunc('month',p_month::timestamp)+interval '1 month'),0)::bigint
 from public.saas_plans p where p.active order by p.monthly_price_paise;
end $$;
revoke all on function public.platform_billing_report(date) from public,anon;
grant execute on function public.platform_billing_report(date) to authenticated;
