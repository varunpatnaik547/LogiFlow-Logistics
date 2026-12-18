-- Bound amendment input for direct authenticated RPC clients.
create or replace function public.amend_lorry_receipt(p_org uuid,p_lr uuid,p_data jsonb,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_old public.lorry_receipts; v_consignor text:=trim(coalesce(p_data->>'consignor','')); v_consignee text:=trim(coalesce(p_data->>'consignee','')); v_terms text:=trim(coalesce(p_data->>'payment_terms','')); v_eway text:=trim(coalesce(p_data->>'eway_bill_reference','')); v_remarks text:=trim(coalesce(p_data->>'remarks','')); begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid reason'; end if;
 if length(v_consignor) not between 2 and 160 or length(v_consignee) not between 2 and 160 or length(v_terms)>160 or length(v_eway)>100 or length(v_remarks)>1000 then raise exception 'Invalid amendment fields'; end if;
 select * into v_old from public.lorry_receipts where organization_id=p_org and id=p_lr for update;
 if not found or v_old.status<>'issued' then raise exception 'Issued LR required'; end if;
 update public.lorry_receipts set consignor=v_consignor,consignee=v_consignee,payment_terms=nullif(v_terms,''),eway_bill_reference=nullif(v_eway,''),remarks=nullif(v_remarks,''),version=version+1 where id=p_lr;
 insert into public.lorry_receipt_events(organization_id,lorry_receipt_id,action,details,actor_id)
 values(p_org,p_lr,'amended',jsonb_build_object('reason',trim(p_reason),'old',jsonb_build_object('consignor',v_old.consignor,'consignee',v_old.consignee,'payment_terms',v_old.payment_terms,'eway_bill_reference',v_old.eway_bill_reference,'remarks',v_old.remarks),'new',jsonb_build_object('consignor',v_consignor,'consignee',v_consignee,'payment_terms',v_terms,'eway_bill_reference',v_eway,'remarks',v_remarks)),auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'lr.amended','lorry_receipt',p_lr); end $$;
