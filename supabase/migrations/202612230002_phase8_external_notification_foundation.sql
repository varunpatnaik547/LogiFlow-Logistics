-- Phase 8.4 disabled, synthetic-only external notification foundation. No provider calls.
create table public.external_message_templates (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 channel text not null check(channel in ('email','sms','whatsapp','push')),
 code text not null check(code ~ '^[a-z0-9_]{3,64}$'),
 subject text not null default '' check(length(subject)<=160),
 body text not null check(length(body) between 1 and 1000),
 synthetic_only boolean not null default true check(synthetic_only),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,channel,code)
);
create table public.external_notification_preferences (
 organization_id uuid not null, user_id uuid not null,
 channel text not null check(channel in ('email','sms','whatsapp','push')),
 enabled boolean not null default false, updated_at timestamptz not null default now(),
 primary key(organization_id,user_id,channel),
 foreign key(organization_id,user_id) references public.organization_members(organization_id,user_id) on delete restrict
);
create table public.external_delivery_jobs (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,
 recipient_user_id uuid not null, template_id uuid not null, idempotency_key uuid not null,
 status text not null default 'queued' check(status in ('queued','retry','mock_delivered','suppressed','failed')),
 attempts integer not null default 0 check(attempts between 0 and 3),
 next_attempt_at timestamptz not null default now(), completed_at timestamptz,
 created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,idempotency_key),
 foreign key(organization_id,recipient_user_id) references public.organization_members(organization_id,user_id) on delete restrict,
 foreign key(organization_id,template_id) references public.external_message_templates(organization_id,id) on delete restrict
);
create index external_delivery_jobs_due_idx on public.external_delivery_jobs(next_attempt_at,id) where status in ('queued','retry');
create table public.external_delivery_attempts (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, job_id uuid not null,
 attempt_number integer not null check(attempt_number between 1 and 3),
 outcome text not null check(outcome in ('mock_delivered','retry','suppressed','failed')),
 reason text not null check(length(reason) between 2 and 80),
 created_at timestamptz not null default now(),
 unique(organization_id,job_id,attempt_number),
 foreign key(organization_id,job_id) references public.external_delivery_jobs(organization_id,id) on delete restrict
);
create index external_delivery_attempts_job_idx on public.external_delivery_attempts(organization_id,job_id,created_at);
alter table public.external_message_templates enable row level security;
alter table public.external_notification_preferences enable row level security;
alter table public.external_delivery_jobs enable row level security;
alter table public.external_delivery_attempts enable row level security;
revoke all on public.external_message_templates,public.external_notification_preferences,public.external_delivery_jobs,public.external_delivery_attempts from public,anon,authenticated;
grant select on public.external_message_templates,public.external_delivery_jobs,public.external_delivery_attempts to authenticated;
grant select,insert,update(enabled,updated_at) on public.external_notification_preferences to authenticated;
create policy external_templates_manager_read on public.external_message_templates for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]));
create policy external_jobs_manager_read on public.external_delivery_jobs for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]));
create policy external_attempts_manager_read on public.external_delivery_attempts for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]));
create policy external_preferences_self on public.external_notification_preferences for all to authenticated
 using(user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=external_notification_preferences.organization_id and m.user_id=auth.uid() and m.status='active'))
 with check(user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=external_notification_preferences.organization_id and m.user_id=auth.uid() and m.status='active'));

create function public.create_synthetic_message_template(p_org uuid,p_channel text,p_code text,p_subject text,p_body text) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare v_id uuid;
begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if p_channel not in ('email','sms','whatsapp','push') or p_code is null or p_code !~ '^[a-z0-9_]{3,64}$'
  or length(coalesce(p_subject,''))>160 or length(coalesce(p_body,'')) not between 1 and 1000 then raise exception 'Invalid synthetic template'; end if;
 insert into public.external_message_templates(organization_id,channel,code,subject,body,created_by)
 values(p_org,p_channel,p_code,coalesce(p_subject,''),p_body,auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 values(p_org,auth.uid(),'notification.synthetic_template_created','external_message_template',v_id);
 return v_id;
end $$;
revoke all on function public.create_synthetic_message_template(uuid,text,text,text,text) from public,anon;
grant execute on function public.create_synthetic_message_template(uuid,text,text,text,text) to authenticated;

-- Private fixture queue: no addresses, phone numbers, push tokens, or provider IDs are stored.
create function public.enqueue_synthetic_delivery(p_org uuid,p_recipient uuid,p_template uuid,p_key uuid) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare v_id uuid; v_existing public.external_delivery_jobs;
begin
 if p_key is null or not exists(select 1 from public.external_message_templates where organization_id=p_org and id=p_template and synthetic_only)
  or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_recipient and status='active') then
  raise exception 'Invalid synthetic delivery'; end if;
 select * into v_existing from public.external_delivery_jobs where organization_id=p_org and idempotency_key=p_key;
 if found then
  if v_existing.recipient_user_id<>p_recipient or v_existing.template_id<>p_template then raise exception 'Idempotency key conflict'; end if;
  return v_existing.id;
 end if;
 insert into public.external_delivery_jobs(organization_id,recipient_user_id,template_id,idempotency_key)
 values(p_org,p_recipient,p_template,p_key) on conflict(organization_id,idempotency_key) do nothing returning id into v_id;
 if v_id is null then
  select * into v_existing from public.external_delivery_jobs where organization_id=p_org and idempotency_key=p_key;
  if v_existing.recipient_user_id<>p_recipient or v_existing.template_id<>p_template then raise exception 'Idempotency key conflict'; end if;
  return v_existing.id;
 end if;
 return v_id;
end $$;
revoke all on function public.enqueue_synthetic_delivery(uuid,uuid,uuid,uuid) from public,anon,authenticated;

create function public.process_synthetic_delivery(p_job uuid,p_result text) returns text
language plpgsql security definer set search_path=pg_catalog as $$
declare j public.external_delivery_jobs; v_channel text; v_status text; v_reason text; v_attempt integer;
begin
 if p_result is null or p_result not in ('success','failure') then raise exception 'Invalid mock result'; end if;
 select * into j from public.external_delivery_jobs where id=p_job for update;
 if not found or j.status not in ('queued','retry') or j.next_attempt_at>now() then raise exception 'Job is not due'; end if;
 select channel into v_channel from public.external_message_templates where organization_id=j.organization_id and id=j.template_id;
 v_attempt:=j.attempts+1;
 if not exists(select 1 from public.organization_members m
  join public.external_notification_preferences p on p.organization_id=m.organization_id and p.user_id=m.user_id and p.channel=v_channel
  where m.organization_id=j.organization_id and m.user_id=j.recipient_user_id and m.status='active' and p.enabled) then
  v_status:='suppressed'; v_reason:='preference_or_membership';
 elsif p_result='success' then v_status:='mock_delivered'; v_reason:='mock_success';
 elsif v_attempt>=3 then v_status:='failed'; v_reason:='retry_limit';
 else v_status:='retry'; v_reason:='mock_failure'; end if;
 update public.external_delivery_jobs set status=v_status,attempts=v_attempt,
  next_attempt_at=case when v_status='retry' then now()+make_interval(secs=>30*power(2,j.attempts)::integer) else next_attempt_at end,
  completed_at=case when v_status in ('mock_delivered','suppressed','failed') then now() else null end where id=j.id;
 insert into public.external_delivery_attempts(organization_id,job_id,attempt_number,outcome,reason)
 values(j.organization_id,j.id,v_attempt,v_status,v_reason);
 return v_status;
end $$;
revoke all on function public.process_synthetic_delivery(uuid,text) from public,anon,authenticated;
