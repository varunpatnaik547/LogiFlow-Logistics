-- Durable test-mode checkout and webhook reconciliation. Only the server's
-- service_role may attach provider IDs or apply verified webhook events.
create table public.billing_checkout_intents (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 plan_code text not null references public.saas_plans(code),
 request_key uuid not null,
 provider_plan_id text,
 provider_subscription_id text unique,
 status text not null default 'pending' check(status in ('pending','created','active','failed','canceled')),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,request_key),
 check((provider_subscription_id is null and provider_plan_id is null) or (provider_subscription_id is not null and provider_plan_id is not null))
);
create unique index billing_checkout_one_open_idx on public.billing_checkout_intents(organization_id)
 where status in ('pending','created');
create index billing_checkout_org_created_idx on public.billing_checkout_intents(organization_id,created_at desc);
create trigger billing_checkout_touch before update on public.billing_checkout_intents
 for each row execute function public.touch_updated_at();
alter table public.billing_checkout_intents enable row level security;
revoke all on public.billing_checkout_intents from public,anon,authenticated;
grant select on public.billing_checkout_intents to authenticated;
create policy billing_checkout_owner_read on public.billing_checkout_intents for select to authenticated
 using(public.has_org_role(organization_id,array['owner']::public.member_role[]));

alter table public.organization_subscriptions add column last_provider_event_at timestamptz;
alter table public.saas_billing_events
 add column provider_payment_id text,
 add column provider_refund_id text;
create unique index saas_billing_capture_payment_idx on public.saas_billing_events(provider_payment_id)
 where event_type='payment.captured';
create unique index saas_billing_refund_idx on public.saas_billing_events(provider_refund_id)
 where event_type='payment.refunded';
alter table public.saas_billing_events add constraint billing_provider_identity check(
 (event_type='payment.captured' and provider_payment_id is not null and provider_refund_id is null)
 or (event_type='payment.refunded' and provider_payment_id is not null and provider_refund_id is not null));

create table public.razorpay_webhook_receipts (
 provider_event_id text primary key,
 payload_sha256 text not null check(payload_sha256 ~ '^[0-9a-f]{64}$'),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 checkout_intent_id uuid,
 event_type text not null,
 occurred_at timestamptz not null,
 processed_at timestamptz not null default now(),
 foreign key(organization_id,checkout_intent_id) references public.billing_checkout_intents(organization_id,id) on delete restrict
);
create index razorpay_receipts_org_processed_idx on public.razorpay_webhook_receipts(organization_id,processed_at desc);
alter table public.razorpay_webhook_receipts enable row level security;
revoke all on public.razorpay_webhook_receipts from public,anon,authenticated;

create function public.begin_billing_checkout(p_org uuid,p_plan text,p_request_key uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare v_id uuid; v_sub public.organization_subscriptions;
begin
 if not public.has_org_role(p_org,array['owner']::public.member_role[]) then raise exception 'Owner required' using errcode='42501'; end if;
 if p_request_key is null or p_plan not in ('starter','growth','pro') or not exists(select 1 from public.saas_plans where code=p_plan and active and monthly_price_paise>0) then
  raise exception 'Invalid checkout request' using errcode='22023'; end if;
 select * into v_sub from public.organization_subscriptions where organization_id=p_org for update;
 if not found then raise exception 'Subscription required' using errcode='P0002'; end if;
 if v_sub.provider_subscription_id is not null and v_sub.status in ('active','past_due') then
  raise exception 'Cancel or reconcile existing provider subscription first' using errcode='P0001'; end if;
 select id into v_id from public.billing_checkout_intents where organization_id=p_org and request_key=p_request_key;
 if found then return v_id; end if;
 insert into public.billing_checkout_intents(organization_id,plan_code,request_key,created_by)
 values(p_org,p_plan,p_request_key,auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 values(p_org,auth.uid(),'billing.checkout_started','billing_checkout_intent',v_id,jsonb_build_object('plan',p_plan));
 return v_id;
end $$;
revoke all on function public.begin_billing_checkout(uuid,text,uuid) from public,anon;
grant execute on function public.begin_billing_checkout(uuid,text,uuid) to authenticated;

create function public.bind_billing_provider_subscription(p_intent uuid,p_provider_plan text,p_provider_subscription text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare v_intent public.billing_checkout_intents;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 if p_provider_plan !~ '^plan_[A-Za-z0-9]{6,64}$' or p_provider_subscription !~ '^sub_[A-Za-z0-9]{6,64}$' then raise exception 'Invalid provider identity' using errcode='22023'; end if;
 select * into v_intent from public.billing_checkout_intents where id=p_intent for update;
 if not found or v_intent.status not in ('pending','created') then raise exception 'Open intent required' using errcode='P0002'; end if;
 if v_intent.provider_subscription_id is not null and (v_intent.provider_subscription_id<>p_provider_subscription or v_intent.provider_plan_id<>p_provider_plan) then raise exception 'Intent already bound' using errcode='P0001'; end if;
 update public.billing_checkout_intents set provider_plan_id=p_provider_plan,provider_subscription_id=p_provider_subscription,status='created' where id=p_intent;
end $$;
revoke all on function public.bind_billing_provider_subscription(uuid,text,text) from public,anon,authenticated;
grant execute on function public.bind_billing_provider_subscription(uuid,text,text) to service_role;

create function public.mark_billing_checkout_failed(p_intent uuid) returns void
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 update public.billing_checkout_intents set status='failed' where id=p_intent and status='pending';
end $$;
revoke all on function public.mark_billing_checkout_failed(uuid) from public,anon,authenticated;
grant execute on function public.mark_billing_checkout_failed(uuid) to service_role;

create function public.mark_billing_cancel_requested(p_org uuid) returns void
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if not public.has_org_role(p_org,array['owner']::public.member_role[]) then raise exception 'Owner required' using errcode='42501'; end if;
 update public.organization_subscriptions set cancel_at_period_end=true where organization_id=p_org and provider_subscription_id is not null and status='active';
 if not found then raise exception 'Active paid subscription required' using errcode='P0002'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 values(p_org,auth.uid(),'billing.cancellation_requested','organization',p_org);
end $$;
revoke all on function public.mark_billing_cancel_requested(uuid) from public,anon;
grant execute on function public.mark_billing_cancel_requested(uuid) to authenticated;

create function public.reconcile_razorpay_webhook(
 p_event_id text,p_payload_sha256 text,p_event_type text,p_subscription_id text,p_plan_id text,
 p_payment_id text,p_refund_id text,p_amount_paise bigint,p_currency text,
 p_period_start timestamptz,p_period_end timestamptz,p_occurred_at timestamptz)
returns text language plpgsql security definer set search_path=pg_catalog as $$
declare v_intent public.billing_checkout_intents; v_sub public.organization_subscriptions;
 v_existing public.razorpay_webhook_receipts; v_org uuid; v_plan text; v_captured bigint; v_refunded bigint;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 if p_event_id !~ '^[A-Za-z0-9_-]{8,128}$' or p_payload_sha256 !~ '^[0-9a-f]{64}$'
  or p_event_type not in ('subscription.activated','subscription.charged','subscription.halted','subscription.paused','subscription.cancelled','subscription.completed','refund.processed')
  or p_occurred_at is null or p_occurred_at>now()+interval '5 minutes' then raise exception 'Invalid provider event' using errcode='22023'; end if;
 select * into v_existing from public.razorpay_webhook_receipts where provider_event_id=p_event_id;
 if found then
  if v_existing.payload_sha256<>p_payload_sha256 then raise exception 'Event identity collision' using errcode='23505'; end if;
  return 'duplicate';
 end if;
 if p_event_type='refund.processed' then
  if p_payment_id !~ '^pay_[A-Za-z0-9]{6,64}$' or p_refund_id !~ '^rfnd_[A-Za-z0-9]{6,64}$' or p_amount_paise<=0 or p_currency<>'INR' then raise exception 'Invalid refund' using errcode='22023'; end if;
  select organization_id,plan_code into v_org,v_plan from public.saas_billing_events
   where provider_payment_id=p_payment_id and event_type='payment.captured' for update;
  if not found then raise exception 'Captured payment required' using errcode='P0002'; end if;
  select coalesce(sum(amount_paise),0) into v_refunded from public.saas_billing_events
   where provider_payment_id=p_payment_id and event_type='payment.refunded';
  select amount_paise into v_captured from public.saas_billing_events
   where provider_payment_id=p_payment_id and event_type='payment.captured';
  if v_refunded+p_amount_paise>v_captured then raise exception 'Refund exceeds captured payment' using errcode='P0001'; end if;
  insert into public.razorpay_webhook_receipts(provider_event_id,payload_sha256,organization_id,event_type,occurred_at)
   values(p_event_id,p_payload_sha256,v_org,p_event_type,p_occurred_at);
  insert into public.saas_billing_events(organization_id,plan_code,provider,provider_event_id,event_type,amount_paise,provider_payment_id,provider_refund_id,occurred_at)
   values(v_org,v_plan,'razorpay',p_event_id,'payment.refunded',p_amount_paise,p_payment_id,p_refund_id,p_occurred_at);
  return 'processed';
 end if;
 if p_subscription_id !~ '^sub_[A-Za-z0-9]{6,64}$' or p_plan_id !~ '^plan_[A-Za-z0-9]{6,64}$' then raise exception 'Invalid subscription identity' using errcode='22023'; end if;
 select * into v_intent from public.billing_checkout_intents where provider_subscription_id=p_subscription_id for update;
 if not found or v_intent.provider_plan_id<>p_plan_id then raise exception 'Unknown or mismatched checkout' using errcode='P0002'; end if;
 v_org:=v_intent.organization_id; v_plan:=v_intent.plan_code;
 select * into v_sub from public.organization_subscriptions where organization_id=v_org for update;
 if v_sub.provider_subscription_id is not null and v_sub.provider_subscription_id<>p_subscription_id and v_sub.status in ('active','past_due') then raise exception 'Different active provider subscription' using errcode='P0001'; end if;
 if p_event_type in ('subscription.activated','subscription.charged') then
  if p_period_start is null or p_period_end is null or p_period_end<=p_period_start or p_period_end>now()+interval '2 years' then raise exception 'Invalid billing period' using errcode='22023'; end if;
 end if;
 if p_event_type='subscription.charged' then
  if p_payment_id !~ '^pay_[A-Za-z0-9]{6,64}$' or p_amount_paise<=0 or p_currency<>'INR' then raise exception 'Invalid captured payment' using errcode='22023'; end if;
 end if;
 insert into public.razorpay_webhook_receipts(provider_event_id,payload_sha256,organization_id,checkout_intent_id,event_type,occurred_at)
 values(p_event_id,p_payload_sha256,v_org,v_intent.id,p_event_type,p_occurred_at);
 if p_event_type='subscription.charged' then
  insert into public.saas_billing_events(organization_id,plan_code,provider,provider_event_id,event_type,amount_paise,provider_payment_id,occurred_at)
  values(v_org,v_plan,'razorpay',p_event_id,'payment.captured',p_amount_paise,p_payment_id,p_occurred_at)
  on conflict do nothing;
 end if;
 if v_sub.last_provider_event_at is not null and p_occurred_at<v_sub.last_provider_event_at then return 'stale'; end if;
 if p_event_type in ('subscription.activated','subscription.charged') then
  update public.organization_subscriptions set plan_code=v_plan,status='active',provider='razorpay',provider_subscription_id=p_subscription_id,
   period_starts_at=p_period_start,period_ends_at=p_period_end,grace_ends_at=null,
   cancel_at_period_end=case when v_sub.provider_subscription_id=p_subscription_id then v_sub.cancel_at_period_end else false end,
   last_provider_event_at=p_occurred_at
  where organization_id=v_org;
  update public.billing_checkout_intents set status='active' where id=v_intent.id;
 elsif p_event_type in ('subscription.halted','subscription.paused') then
  update public.organization_subscriptions set status='past_due',grace_ends_at=greatest(period_ends_at,now())+interval '3 days',last_provider_event_at=p_occurred_at
  where organization_id=v_org and provider_subscription_id=p_subscription_id;
 elsif p_event_type in ('subscription.cancelled','subscription.completed') then
  update public.organization_subscriptions set status=case when p_event_type='subscription.completed' then 'expired' else 'canceled' end,
   grace_ends_at=null,cancel_at_period_end=false,last_provider_event_at=p_occurred_at
  where organization_id=v_org and provider_subscription_id=p_subscription_id;
  update public.billing_checkout_intents set status='canceled' where id=v_intent.id;
 end if;
 insert into public.subscription_history(organization_id,event_type,old_plan_code,new_plan_code,old_status,new_status,details)
 values(v_org,p_event_type,v_sub.plan_code,(select plan_code from public.organization_subscriptions where organization_id=v_org),v_sub.status,
  (select status from public.organization_subscriptions where organization_id=v_org),jsonb_build_object('provider_event_id',p_event_id));
 return 'processed';
end $$;
revoke all on function public.reconcile_razorpay_webhook(text,text,text,text,text,text,text,bigint,text,timestamptz,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.reconcile_razorpay_webhook(text,text,text,text,text,text,text,bigint,text,timestamptz,timestamptz,timestamptz) to service_role;
