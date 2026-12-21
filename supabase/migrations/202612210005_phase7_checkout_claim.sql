alter table public.billing_checkout_intents drop constraint billing_checkout_intents_status_check;
alter table public.billing_checkout_intents add constraint billing_checkout_intents_status_check
 check(status in ('pending','creating','created','active','failed','canceled'));
drop index public.billing_checkout_one_open_idx;
create unique index billing_checkout_one_open_idx on public.billing_checkout_intents(organization_id)
 where status in ('pending','creating','created');

create function public.claim_billing_checkout_creation(p_intent uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 update public.billing_checkout_intents set status='creating' where id=p_intent and status='pending';
 return found;
end $$;
revoke all on function public.claim_billing_checkout_creation(uuid) from public,anon,authenticated;
grant execute on function public.claim_billing_checkout_creation(uuid) to service_role;

create or replace function public.bind_billing_provider_subscription(p_intent uuid,p_provider_plan text,p_provider_subscription text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare v_intent public.billing_checkout_intents;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 if p_provider_plan !~ '^plan_[A-Za-z0-9]{6,64}$' or p_provider_subscription !~ '^sub_[A-Za-z0-9]{6,64}$' then raise exception 'Invalid provider identity' using errcode='22023'; end if;
 select * into v_intent from public.billing_checkout_intents where id=p_intent for update;
 if not found or v_intent.status not in ('creating','created') then raise exception 'Claimed intent required' using errcode='P0002'; end if;
 if v_intent.provider_subscription_id is not null and (v_intent.provider_subscription_id<>p_provider_subscription or v_intent.provider_plan_id<>p_provider_plan) then raise exception 'Intent already bound' using errcode='P0001'; end if;
 update public.billing_checkout_intents set provider_plan_id=p_provider_plan,provider_subscription_id=p_provider_subscription,status='created' where id=p_intent;
end $$;

create or replace function public.mark_billing_checkout_failed(p_intent uuid) returns void
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 update public.billing_checkout_intents set status='failed' where id=p_intent and status in ('pending','creating');
end $$;
