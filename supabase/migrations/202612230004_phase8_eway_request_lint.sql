-- Remove the unused request-event record variable without changing lifecycle behavior.
create or replace function public.request_synthetic_eway_action(p_org uuid,p_record uuid,p_action text,p_key uuid,p_extend_until timestamptz default null) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare r public.eway_bill_records; v_next text; v_event_action text;
begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if p_key is null or p_action not in ('generate','cancel','extend') then raise exception 'Invalid action'; end if;
 select * into r from public.eway_bill_records where organization_id=p_org and id=p_record for update;
 if not found then raise exception 'E-way draft unavailable'; end if;
 v_event_action:=case p_action when 'generate' then 'generation_requested' when 'cancel' then 'cancellation_requested' else 'extension_requested' end;
 if exists(select 1 from public.eway_bill_events where organization_id=p_org and record_id=p_record and request_key=p_key and action=v_event_action) then
  if p_action='extend' and r.requested_valid_until is distinct from p_extend_until and r.pending_key=p_key then raise exception 'Idempotency key conflict'; end if;
  return r.id;
 end if;
 if exists(select 1 from public.eway_bill_events where organization_id=p_org and record_id=p_record and request_key=p_key) then raise exception 'Idempotency key conflict'; end if;
 if p_action='generate' and r.status in ('draft','generation_failed') then v_next:='generation_pending';
 elsif p_action='cancel' and r.status in ('generated','cancellation_failed','extension_failed') then v_next:='cancellation_pending';
 elsif p_action='extend' and r.status in ('generated','extension_failed') and p_extend_until>r.valid_until
  and p_extend_until<=r.valid_until+interval '30 days' then v_next:='extension_pending';
 else raise exception 'Invalid e-way lifecycle transition'; end if;
 update public.eway_bill_records set status=v_next,pending_key=p_key,
  requested_valid_until=case when p_action='extend' then p_extend_until else null end,updated_at=now() where id=r.id;
 insert into public.eway_bill_events(organization_id,record_id,action,request_key,outcome,from_status,to_status,actor_id)
 values(p_org,r.id,v_event_action,p_key,'requested',r.status,v_next,auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
 values(p_org,auth.uid(),'eway.synthetic_'||p_action||'_requested','eway_bill',r.id);
 return r.id;
end $$;

