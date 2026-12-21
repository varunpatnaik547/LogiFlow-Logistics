create function public.reconcile_razorpay_failed_refund(
 p_event_id text,p_payload_sha256 text,p_payment_id text,p_refund_id text,
 p_amount_paise bigint,p_currency text,p_occurred_at timestamptz)
returns text language plpgsql security definer set search_path=pg_catalog as $$
declare v_request public.saas_refund_requests; v_existing public.razorpay_webhook_receipts;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 if p_event_id !~ '^[A-Za-z0-9_-]{8,128}$' or p_payload_sha256 !~ '^[0-9a-f]{64}$'
  or p_payment_id !~ '^pay_[A-Za-z0-9]{6,64}$' or p_refund_id !~ '^rfnd_[A-Za-z0-9]{6,64}$'
  or p_amount_paise<=0 or p_currency<>'INR' or p_occurred_at is null or p_occurred_at>now()+interval '5 minutes' then raise exception 'Invalid failed refund' using errcode='22023'; end if;
 select * into v_existing from public.razorpay_webhook_receipts where provider_event_id=p_event_id;
 if found then
  if v_existing.payload_sha256<>p_payload_sha256 then raise exception 'Event identity collision' using errcode='23505'; end if;
  return 'duplicate';
 end if;
 select * into v_request from public.saas_refund_requests where provider_refund_id=p_refund_id for update;
 if not found or v_request.provider_payment_id<>p_payment_id or v_request.amount_paise<>p_amount_paise or v_request.status='processed' then raise exception 'Matching pending refund required' using errcode='P0002'; end if;
 insert into public.razorpay_webhook_receipts(provider_event_id,payload_sha256,organization_id,event_type,occurred_at)
 values(p_event_id,p_payload_sha256,v_request.organization_id,'refund.failed',p_occurred_at);
 update public.saas_refund_requests set status='failed' where id=v_request.id;
 insert into public.platform_audit_logs(organization_id,action,details)
 values(v_request.organization_id,'billing.refund_failed',jsonb_build_object('request_id',v_request.id,'provider_event_id',p_event_id));
 return 'processed';
end $$;
revoke all on function public.reconcile_razorpay_failed_refund(text,text,text,text,bigint,text,timestamptz) from public,anon,authenticated;
grant execute on function public.reconcile_razorpay_failed_refund(text,text,text,text,bigint,text,timestamptz) to service_role;
