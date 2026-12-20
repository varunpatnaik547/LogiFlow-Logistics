-- Permit a one-minute public link for short-lived sharing and live expiry verification.
create or replace function public.create_public_tracking_link(p_org uuid,p_booking uuid,p_minutes integer default 10080)
 returns table(link_id uuid,token text) language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_token text;v_id uuid;begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) or p_minutes not between 1 and 43200 then raise exception 'Forbidden or invalid expiry'; end if;
 if not exists(select 1 from public.bookings where organization_id=p_org and id=p_booking) then raise exception 'Booking unavailable'; end if;
 v_token:=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.public_tracking_links(organization_id,booking_id,token_hash,expires_at,created_by)
 values(p_org,p_booking,encode(extensions.digest(v_token,'sha256'),'hex'),now()+make_interval(mins=>p_minutes),auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 values(p_org,auth.uid(),'tracking_link.created','public_tracking_link',v_id,jsonb_build_object('booking_id',p_booking,'minutes',p_minutes));
 link_id:=v_id;token:=v_token;return next;
 end $$;
