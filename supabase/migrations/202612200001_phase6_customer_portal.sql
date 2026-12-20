-- Customer portal identity and narrow, read-only shipment/finance snapshots.
create table public.customer_account_links (
 organization_id uuid not null, customer_id uuid not null, user_id uuid not null references auth.users(id) on delete restrict,
 linked_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 primary key(organization_id,user_id), unique(organization_id,customer_id,user_id),
 foreign key(organization_id,customer_id) references public.customers(organization_id,id) on delete restrict
);
create index customer_account_links_customer_idx on public.customer_account_links(organization_id,customer_id);
alter table public.customer_account_links enable row level security;
revoke all on public.customer_account_links from public,anon,authenticated;
grant select on public.customer_account_links to authenticated;
create policy customer_account_links_select on public.customer_account_links for select to authenticated
 using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[])
 or (user_id=auth.uid() and public.has_org_role(organization_id,array['customer']::public.member_role[])));

create function public.link_customer_account(p_org uuid,p_customer uuid,p_user uuid) returns void
 language plpgsql security definer set search_path=pg_catalog,extensions as $$
 begin
 if not public.has_org_role(p_org,array['owner']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if not exists(select 1 from public.customers where organization_id=p_org and id=p_customer and status='active') then raise exception 'Active customer required'; end if;
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_user and role='customer' and status='active') then raise exception 'Active customer membership required'; end if;
 insert into public.customer_account_links(organization_id,customer_id,user_id,linked_by) values(p_org,p_customer,p_user,auth.uid())
 on conflict(organization_id,user_id) do update set customer_id=excluded.customer_id,linked_by=auth.uid(),created_at=now();
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details)
 values(p_org,auth.uid(),'customer.account_linked','customer',p_customer,jsonb_build_object('user_id',p_user));
 end $$;

create function public.customer_portal_shipments(p_org uuid)
 returns table(booking_id uuid,booking_number text,booking_date date,booking_status text,origin text,destination text,expected_delivery date,
 trip_number text,trip_status text,planned_arrival timestamptz,lr_id uuid,lr_number text,pod_id uuid)
 language sql stable security definer set search_path=pg_catalog,extensions as $$
 select b.id,b.booking_number,b.booking_date,b.status,b.pickup_address,b.delivery_address,b.expected_delivery,
 t.trip_number,t.status,t.planned_arrival,lr.id,lr.lr_number,p.id
 from public.customer_account_links l join public.bookings b on b.organization_id=l.organization_id and b.customer_id=l.customer_id
 left join public.trip_bookings a on a.organization_id=b.organization_id and a.booking_id=b.id and a.status='active'
 left join public.trips t on t.organization_id=a.organization_id and t.id=a.trip_id
 left join public.lorry_receipts lr on lr.organization_id=a.organization_id and lr.trip_booking_id=a.id and lr.status='issued'
 left join public.proof_of_delivery p on p.organization_id=a.organization_id and p.trip_booking_id=a.id and p.status='verified'
 where l.organization_id=p_org and l.user_id=auth.uid()
 and public.has_org_role(p_org,array['customer']::public.member_role[])
 order by b.booking_date desc,b.id limit 500 $$;

create function public.customer_portal_invoices(p_org uuid)
 returns table(invoice_id uuid,invoice_number text,invoice_date date,due_date date,total numeric,amount_paid numeric,credit_total numeric,outstanding numeric,display_status text)
 language sql stable security definer set search_path=pg_catalog,extensions as $$
 select v.id,v.invoice_number,v.invoice_date,v.due_date,v.total,v.amount_paid,v.credit_total,v.outstanding,v.display_status
 from public.customer_account_links l join public.invoice_balances v on v.organization_id=l.organization_id and v.customer_id=l.customer_id
 where l.organization_id=p_org and l.user_id=auth.uid() and v.status='issued'
 and public.has_org_role(p_org,array['customer']::public.member_role[])
 order by v.invoice_date desc,v.id limit 500 $$;

revoke all on function public.link_customer_account(uuid,uuid,uuid),public.customer_portal_shipments(uuid),public.customer_portal_invoices(uuid) from public,anon;
grant execute on function public.link_customer_account(uuid,uuid,uuid),public.customer_portal_shipments(uuid),public.customer_portal_invoices(uuid) to authenticated;
