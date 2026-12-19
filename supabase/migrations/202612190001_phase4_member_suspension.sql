-- Audited owner-controlled membership suspension for immediate driver access revocation.
create or replace function public.set_member_status(p_org uuid,p_user uuid,p_status public.member_status) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_member public.organization_members; begin
 if not public.has_org_role(p_org,array['owner']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if p_user=auth.uid() or p_status is null then raise exception 'Invalid member status change'; end if;
 select * into v_member from public.organization_members where organization_id=p_org and user_id=p_user for update;
 if not found or v_member.role='owner' then raise exception 'Member unavailable'; end if;
 if v_member.status=p_status then return; end if;
 update public.organization_members set status=p_status where organization_id=p_org and user_id=p_user;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 values(p_org,auth.uid(),'member.status_changed','organization_member',p_user,jsonb_build_object('from',v_member.status,'to',p_status)); end $$;
revoke all on function public.set_member_status(uuid,uuid,public.member_status) from public,anon;
grant execute on function public.set_member_status(uuid,uuid,public.member_status) to authenticated;
