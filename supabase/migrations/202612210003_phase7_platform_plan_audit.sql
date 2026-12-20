create function public.platform_update_plan(p_code text,p_price_paise bigint,p_members integer,
 p_vehicles integer,p_bookings integer,p_reason text) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare v_old public.saas_plans;
begin
 if not public.is_platform_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_code='trial' or p_code not in ('starter','growth','pro') then raise exception 'Paid plan required' using errcode='22023'; end if;
 if p_price_paise not between 100 and 100000000 or p_members not between 1 and 100000
  or p_vehicles not between 1 and 100000 or p_bookings not between 1 and 1000000
  or length(trim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'Invalid plan change' using errcode='22023'; end if;
 select * into v_old from public.saas_plans where code=p_code for update;
 if not found then raise exception 'Plan not found' using errcode='P0002'; end if;
 update public.saas_plans set monthly_price_paise=p_price_paise,max_members=p_members,
  max_vehicles=p_vehicles,max_monthly_bookings=p_bookings where code=p_code;
 insert into public.platform_audit_logs(actor_id,action,details)
 values(auth.uid(),'plan.updated',jsonb_build_object('plan',p_code,'old_price_paise',v_old.monthly_price_paise,
  'new_price_paise',p_price_paise,'old_limits',jsonb_build_array(v_old.max_members,v_old.max_vehicles,v_old.max_monthly_bookings),
  'new_limits',jsonb_build_array(p_members,p_vehicles,p_bookings),'reason',trim(p_reason)));
end $$;
revoke all on function public.platform_update_plan(text,bigint,integer,integer,integer,text) from public,anon;
grant execute on function public.platform_update_plan(text,bigint,integer,integer,integer,text) to authenticated;

create function public.platform_recent_audit(p_limit integer default 50)
returns table(id bigint,actor_id uuid,organization_id uuid,action text,details jsonb,created_at timestamptz)
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not public.is_platform_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_limit not between 1 and 100 then raise exception 'Invalid limit' using errcode='22023'; end if;
 return query select l.id,l.actor_id,l.organization_id,l.action,l.details,l.created_at
 from public.platform_audit_logs l order by l.created_at desc,l.id desc limit p_limit;
end $$;
revoke all on function public.platform_recent_audit(integer) from public,anon;
grant execute on function public.platform_recent_audit(integer) to authenticated;
