-- Preserve row lock and remove unused PL/pgSQL variable.
create or replace function public.link_driver_user(p_org uuid,p_driver uuid,p_user uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
 begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 perform 1 from public.drivers where organization_id=p_org and id=p_driver for update;
 if not found then raise exception 'Driver unavailable'; end if;
 if p_user is not null and not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_user and role='driver' and status='active') then raise exception 'Active driver membership required'; end if;
 if p_user is null and exists(select 1 from public.trips where organization_id=p_org and driver_id=p_driver and status in ('vehicle_assigned','loading','dispatched','in_transit','arrived','unloading')) then raise exception 'Driver has active trips'; end if;
 update public.drivers set auth_user_id=p_user where id=p_driver;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),'driver.account_linked','driver',p_driver,jsonb_build_object('user_id',p_user));
 end $$;
