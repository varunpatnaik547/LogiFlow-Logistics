create table public.saas_refund_requests (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 provider_payment_id text not null check(provider_payment_id ~ '^pay_[A-Za-z0-9]{6,64}$'),
 amount_paise bigint not null check(amount_paise>0),
 idempotency_key uuid not null unique,
 provider_refund_id text unique,
 status text not null default 'pending' check(status in ('pending','processed','failed')),
 requested_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index saas_refund_requests_payment_idx on public.saas_refund_requests(provider_payment_id,status);
create trigger saas_refund_requests_touch before update on public.saas_refund_requests
 for each row execute function public.touch_updated_at();
alter table public.saas_refund_requests enable row level security;
revoke all on public.saas_refund_requests from public,anon,authenticated;

create function public.platform_begin_refund(p_payment_id text,p_amount_paise bigint,p_key uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare v_capture public.saas_billing_events; v_id uuid; v_used bigint;
begin
 if not public.is_platform_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_payment_id !~ '^pay_[A-Za-z0-9]{6,64}$' or p_amount_paise<=0 or p_key is null then raise exception 'Invalid refund request' using errcode='22023'; end if;
 select * into v_capture from public.saas_billing_events where provider_payment_id=p_payment_id and event_type='payment.captured' for update;
 if not found then raise exception 'Captured SaaS payment required' using errcode='P0002'; end if;
 select id into v_id from public.saas_refund_requests where idempotency_key=p_key;
 if found then
  if not exists(select 1 from public.saas_refund_requests where id=v_id and provider_payment_id=p_payment_id and amount_paise=p_amount_paise) then raise exception 'Refund key reused with different request' using errcode='23505'; end if;
  return v_id;
 end if;
 select coalesce((select sum(amount_paise) from public.saas_billing_events where provider_payment_id=p_payment_id and event_type='payment.refunded'),0)
  + coalesce((select sum(amount_paise) from public.saas_refund_requests where provider_payment_id=p_payment_id and status='pending'),0)
 into v_used;
 if v_used+p_amount_paise>v_capture.amount_paise then raise exception 'Refund exceeds available balance' using errcode='P0001'; end if;
 insert into public.saas_refund_requests(organization_id,provider_payment_id,amount_paise,idempotency_key,requested_by)
 values(v_capture.organization_id,p_payment_id,p_amount_paise,p_key,auth.uid()) returning id into v_id;
 insert into public.platform_audit_logs(actor_id,organization_id,action,details)
 values(auth.uid(),v_capture.organization_id,'billing.refund_requested',jsonb_build_object('payment_id',p_payment_id,'amount_paise',p_amount_paise,'request_id',v_id));
 return v_id;
end $$;
revoke all on function public.platform_begin_refund(text,bigint,uuid) from public,anon;
grant execute on function public.platform_begin_refund(text,bigint,uuid) to authenticated;

create function public.platform_refund_request_details(p_id uuid)
returns table(provider_payment_id text,amount_paise bigint,idempotency_key uuid,provider_refund_id text,status text)
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not public.is_platform_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
 return query select r.provider_payment_id,r.amount_paise,r.idempotency_key,r.provider_refund_id,r.status
 from public.saas_refund_requests r where r.id=p_id;
end $$;
revoke all on function public.platform_refund_request_details(uuid) from public,anon;
grant execute on function public.platform_refund_request_details(uuid) to authenticated;

create function public.bind_razorpay_refund(p_request uuid,p_refund text) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare v_request public.saas_refund_requests;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 if p_refund !~ '^rfnd_[A-Za-z0-9]{6,64}$' then raise exception 'Invalid refund identity' using errcode='22023'; end if;
 select * into v_request from public.saas_refund_requests where id=p_request for update;
 if not found or v_request.status='failed' then raise exception 'Refund request unavailable' using errcode='P0002'; end if;
 if v_request.provider_refund_id is not null and v_request.provider_refund_id<>p_refund then raise exception 'Refund already bound' using errcode='P0001'; end if;
 update public.saas_refund_requests set provider_refund_id=p_refund,
  status=case when exists(select 1 from public.saas_billing_events where provider_refund_id=p_refund and event_type='payment.refunded') then 'processed' else 'pending' end
 where id=p_request;
end $$;
revoke all on function public.bind_razorpay_refund(uuid,text) from public,anon,authenticated;
grant execute on function public.bind_razorpay_refund(uuid,text) to service_role;

create function public.mark_razorpay_refund_processed() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if new.event_type='payment.refunded' then
  update public.saas_refund_requests set status='processed'
  where provider_refund_id=new.provider_refund_id and provider_payment_id=new.provider_payment_id and amount_paise=new.amount_paise;
 end if;
 return new;
end $$;
revoke all on function public.mark_razorpay_refund_processed() from public,anon,authenticated;
create trigger saas_refund_ledger_processed after insert on public.saas_billing_events
for each row execute function public.mark_razorpay_refund_processed();

create function public.platform_recent_captures(p_limit integer default 30)
returns table(organization_name text,provider_payment_id text,amount_paise bigint,refunded_paise bigint,occurred_at timestamptz)
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not public.is_platform_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode='22023'; end if;
 return query select o.name,e.provider_payment_id,e.amount_paise,
  (select coalesce(sum(r.amount_paise),0)::bigint from public.saas_billing_events r where r.provider_payment_id=e.provider_payment_id and r.event_type='payment.refunded'),e.occurred_at
 from public.saas_billing_events e join public.organizations o on o.id=e.organization_id
 where e.event_type='payment.captured' order by e.occurred_at desc,e.id desc limit p_limit;
end $$;
revoke all on function public.platform_recent_captures(integer) from public,anon;
grant execute on function public.platform_recent_captures(integer) to authenticated;
