-- Revocable public shipment status links. Raw tokens are returned only at creation.
create table public.public_tracking_links (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, booking_id uuid not null,
 token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null, revoked_at timestamptz,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 window_started timestamptz not null default now(),window_views integer not null default 0 check(window_views between 0 and 30),
 total_views bigint not null default 0,
 unique(organization_id,id),
 foreign key(organization_id,booking_id) references public.bookings(organization_id,id) on delete restrict
);
create index public_tracking_links_booking_idx on public.public_tracking_links(organization_id,booking_id,created_at desc);
create index public_tracking_links_expiry_idx on public.public_tracking_links(expires_at) where revoked_at is null;
alter table public.public_tracking_links enable row level security;
revoke all on public.public_tracking_links from public,anon,authenticated;
grant select(id,organization_id,booking_id,expires_at,revoked_at,created_at,total_views) on public.public_tracking_links to authenticated;
create policy public_tracking_links_manager_select on public.public_tracking_links for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]));

create function public.create_public_tracking_link(p_org uuid,p_booking uuid,p_minutes integer default 10080)
 returns table(link_id uuid,token text) language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_token text;v_id uuid;begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) or p_minutes not between 15 and 43200 then raise exception 'Forbidden or invalid expiry'; end if;
 if not exists(select 1 from public.bookings where organization_id=p_org and id=p_booking) then raise exception 'Booking unavailable'; end if;
 v_token:=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.public_tracking_links(organization_id,booking_id,token_hash,expires_at,created_by)
 values(p_org,p_booking,encode(extensions.digest(v_token,'sha256'),'hex'),now()+make_interval(mins=>p_minutes),auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 values(p_org,auth.uid(),'tracking_link.created','public_tracking_link',v_id,jsonb_build_object('booking_id',p_booking,'minutes',p_minutes));
 link_id:=v_id;token:=v_token;return next;
 end $$;

create function public.revoke_public_tracking_link(p_org uuid,p_link uuid) returns void
 language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_booking uuid;begin
 if not public.has_org_role(p_org,array['owner','operations_manager']::public.member_role[]) then raise exception 'Forbidden'; end if;
 update public.public_tracking_links set revoked_at=now() where organization_id=p_org and id=p_link and revoked_at is null returning booking_id into v_booking;
 if not found then raise exception 'Active link unavailable'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 values(p_org,auth.uid(),'tracking_link.revoked','public_tracking_link',p_link,jsonb_build_object('booking_id',v_booking));
 end $$;

create function public.public_tracking_snapshot(p_token text) returns jsonb
 language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_link public.public_tracking_links;v_status text;v_date date;begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
 select * into v_link from public.public_tracking_links where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') for update;
 if not found or v_link.revoked_at is not null or v_link.expires_at<=now() then return null; end if;
 if v_link.window_started<=now()-interval '1 minute' then
  update public.public_tracking_links set window_started=now(),window_views=1,total_views=total_views+1 where id=v_link.id;
 elsif v_link.window_views>=30 then
  raise exception 'Rate limit exceeded' using errcode='P0001';
 else
  update public.public_tracking_links set window_views=window_views+1,total_views=total_views+1 where id=v_link.id;
 end if;
 select b.status,b.expected_delivery into v_status,v_date from public.bookings b where b.organization_id=v_link.organization_id and b.id=v_link.booking_id;
 if not found then return null; end if;
 return jsonb_build_object('status',case v_status when 'in_transit' then 'In transit' when 'delivered' then 'Delivered' when 'cancelled' then 'Cancelled' when 'assigned' then 'Preparing' when 'partially_assigned' then 'Preparing' else 'Processing' end,'expected_delivery',v_date);
 end $$;

revoke all on function public.create_public_tracking_link(uuid,uuid,integer),public.revoke_public_tracking_link(uuid,uuid),public.public_tracking_snapshot(text) from public,anon,authenticated;
grant execute on function public.create_public_tracking_link(uuid,uuid,integer),public.revoke_public_tracking_link(uuid,uuid) to authenticated;
grant execute on function public.public_tracking_snapshot(text) to anon,authenticated;
