begin;
do $$
declare v_email public.external_message_templates; v_sms public.external_message_templates;
 v_recipient uuid; v_foreign uuid; v_key uuid:=gen_random_uuid(); v_job uuid; v_repeat uuid;
 v_status text; v_attempts integer; v_audits integer; v_other_template uuid;
begin
 select t.* into v_email from public.external_message_templates t
 join public.external_notification_preferences p on p.organization_id=t.organization_id and p.channel='email' and p.enabled
 join public.organization_members m on m.organization_id=p.organization_id and m.user_id=p.user_id and m.status='active'
 where t.code='phase8_synthetic_email' and t.channel='email' limit 1;
 if v_email.id is null then raise exception 'Synthetic email and opted-in recipient required'; end if;
 select user_id into v_recipient from public.external_notification_preferences
  where organization_id=v_email.organization_id and channel='email' and enabled limit 1;
 select * into v_sms from public.external_message_templates where organization_id=v_email.organization_id and code='phase8_synthetic_sms';
 if v_sms.id is null then raise exception 'Synthetic SMS template required'; end if;
 v_job:=public.enqueue_synthetic_delivery(v_email.organization_id,v_recipient,v_email.id,v_key);
 v_repeat:=public.enqueue_synthetic_delivery(v_email.organization_id,v_recipient,v_email.id,v_key);
 if v_job<>v_repeat then raise exception 'Duplicate enqueue created another job'; end if;
 begin
  perform public.enqueue_synthetic_delivery(v_email.organization_id,v_recipient,v_sms.id,v_key);
  raise exception 'Conflicting idempotency key accepted';
 exception when raise_exception then
  if sqlerrm<>'Idempotency key conflict' then raise; end if;
 end;
 v_status:=public.process_synthetic_delivery(v_job,'failure');
 if v_status<>'retry' then raise exception 'First failure was not queued for retry'; end if;
 update public.external_delivery_jobs set next_attempt_at=now() where id=v_job;
 v_status:=public.process_synthetic_delivery(v_job,'failure');
 if v_status<>'retry' then raise exception 'Second failure was not queued for retry'; end if;
 update public.external_delivery_jobs set next_attempt_at=now() where id=v_job;
 v_status:=public.process_synthetic_delivery(v_job,'success');
 select attempts into v_attempts from public.external_delivery_jobs where id=v_job;
 select count(*) into v_audits from public.external_delivery_attempts where job_id=v_job;
 if v_status<>'mock_delivered' or v_attempts<>3 or v_audits<>3 then raise exception 'Mock success or audit history failed'; end if;
 v_job:=public.enqueue_synthetic_delivery(v_email.organization_id,v_recipient,v_email.id,gen_random_uuid());
 for i in 1..3 loop
  v_status:=public.process_synthetic_delivery(v_job,'failure');
  update public.external_delivery_jobs set next_attempt_at=now() where id=v_job;
 end loop;
 if v_status<>'failed' or (select attempts from public.external_delivery_jobs where id=v_job)<>3 then raise exception 'Retry limit failed'; end if;
 v_job:=public.enqueue_synthetic_delivery(v_email.organization_id,v_recipient,v_sms.id,gen_random_uuid());
 v_status:=public.process_synthetic_delivery(v_job,'success');
 if v_status<>'suppressed' then raise exception 'Disabled SMS preference was ignored'; end if;
 select user_id into v_foreign from public.organization_members where organization_id<>v_email.organization_id
  and user_id not in(select user_id from public.organization_members where organization_id=v_email.organization_id) limit 1;
 if v_foreign is null then raise exception 'Independent recipient fixture required'; end if;
 begin
  perform public.enqueue_synthetic_delivery(v_email.organization_id,v_foreign,v_email.id,gen_random_uuid());
  raise exception 'Foreign recipient accepted';
 exception when raise_exception then
  if sqlerrm<>'Invalid synthetic delivery' then raise; end if;
 end;
 select id into v_other_template from public.external_message_templates where organization_id<>v_email.organization_id limit 1;
 if v_other_template is not null then
  begin
   insert into public.external_delivery_jobs(organization_id,recipient_user_id,template_id,idempotency_key)
   values(v_email.organization_id,v_recipient,v_other_template,gen_random_uuid());
   raise exception 'Cross-tenant template FK accepted';
  exception when foreign_key_violation then null; end;
 end if;
 raise notice 'PASS synthetic queue idempotency, preference, retry limit and audit history';
end $$;
rollback;
