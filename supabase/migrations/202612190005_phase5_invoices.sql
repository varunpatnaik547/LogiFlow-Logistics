-- Tenant invoice numbers, explicit tax rules and immutable issued invoices.
alter table public.numbering_sequences drop constraint numbering_sequences_kind_check;
alter table public.numbering_sequences add constraint numbering_sequences_kind_check check(kind in ('booking','trip','lr','invoice','credit_note'));
create or replace function public.next_tenant_number(p_org uuid,p_kind text) returns text language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_n bigint; begin
 if p_kind not in ('booking','trip','lr','invoice','credit_note') then raise exception 'Invalid numbering kind'; end if;
 insert into public.numbering_sequences(organization_id,kind,next_value) values(p_org,p_kind,2)
 on conflict(organization_id,kind) do update set next_value=public.numbering_sequences.next_value+1
 returning next_value-1 into v_n;
 return upper(p_kind)||'-'||to_char(now() at time zone 'UTC','YYYY')||'-'||lpad(v_n::text,6,'0');
end $$;
revoke all on function public.next_tenant_number(uuid,text) from public,anon,authenticated;

create table public.invoice_tax_rules (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete restrict,
 name text not null check(length(trim(name)) between 2 and 100),
 treatment text not null check(treatment in ('forward_charge','reverse_charge','exempt')),
 rate_percent numeric(5,2) not null check(rate_percent between 0 and 100),
 status text not null default 'active' check(status in ('active','inactive')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,name),
 check(treatment='forward_charge' or rate_percent=0)
);
create table public.freight_invoices (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete restrict,
 invoice_number text not null, customer_id uuid not null, tax_rule_id uuid not null,
 tax_rule_name text not null, tax_treatment text not null check(tax_treatment in ('forward_charge','reverse_charge','exempt')),
 tax_rate_percent numeric(5,2) not null check(tax_rate_percent between 0 and 100),
 invoice_date date not null, due_date date not null,
 subtotal numeric(17,2) not null check(subtotal>=0),additional_charges numeric(17,2) not null default 0 check(additional_charges>=0),
 discount numeric(17,2) not null default 0 check(discount>=0),tax_amount numeric(17,2) not null check(tax_amount>=0),
 total numeric(17,2) generated always as (subtotal+additional_charges-discount+tax_amount) stored,
 status text not null default 'draft' check(status in ('draft','issued','cancelled')),
 notes text check(length(notes)<=1000),cancel_reason text check(length(cancel_reason) between 5 and 500),
 replaces_invoice_id uuid, created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 issued_by uuid references auth.users(id),issued_at timestamptz,cancelled_by uuid references auth.users(id),cancelled_at timestamptz,
 unique(organization_id,id),unique(organization_id,invoice_number),
 foreign key(organization_id,customer_id) references public.customers(organization_id,id) on delete restrict,
 foreign key(organization_id,tax_rule_id) references public.invoice_tax_rules(organization_id,id) on delete restrict,
 foreign key(organization_id,replaces_invoice_id) references public.freight_invoices(organization_id,id) on delete restrict,
 check(due_date>=invoice_date and due_date<=invoice_date+3650),
 check(discount<=subtotal+additional_charges),check(subtotal+additional_charges-discount+tax_amount>0),
 check((status='draft' and issued_by is null and issued_at is null and cancelled_by is null and cancelled_at is null and cancel_reason is null)
 or (status='issued' and issued_by is not null and issued_at is not null and cancelled_by is null and cancelled_at is null and cancel_reason is null)
 or (status='cancelled' and cancelled_by is not null and cancelled_at is not null and cancel_reason is not null))
);
create index freight_invoices_customer_idx on public.freight_invoices(organization_id,customer_id,invoice_date desc);
create index freight_invoices_status_due_idx on public.freight_invoices(organization_id,status,due_date);
create table public.freight_invoice_lines (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, invoice_id uuid not null,
 lorry_receipt_id uuid not null, trip_id uuid not null, description text not null check(length(trim(description)) between 2 and 500),
 amount numeric(17,2) not null check(amount>=0),status text not null default 'active' check(status in ('active','voided')),
 created_at timestamptz not null default now(),unique(organization_id,id),
 foreign key(organization_id,invoice_id) references public.freight_invoices(organization_id,id) on delete restrict,
 foreign key(organization_id,lorry_receipt_id) references public.lorry_receipts(organization_id,id) on delete restrict,
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict
);
create unique index freight_invoice_lines_active_lr_idx on public.freight_invoice_lines(organization_id,lorry_receipt_id) where status='active';
create index freight_invoice_lines_trip_idx on public.freight_invoice_lines(organization_id,trip_id);
create table public.freight_invoice_events (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,invoice_id uuid not null,
 action text not null check(action in ('drafted','issued','cancelled')),details jsonb not null default '{}'::jsonb,
 actor_id uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id),foreign key(organization_id,invoice_id) references public.freight_invoices(organization_id,id) on delete restrict
);
create index freight_invoice_events_idx on public.freight_invoice_events(organization_id,invoice_id,created_at);
do $$ declare t text; begin foreach t in array array['invoice_tax_rules','freight_invoices','freight_invoice_lines','freight_invoice_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop; end $$;
create policy invoice_tax_rules_read on public.invoice_tax_rules for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[]));
create policy freight_invoices_read on public.freight_invoices for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[]));
create policy freight_invoice_lines_read on public.freight_invoice_lines for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[]));
create policy freight_invoice_events_read on public.freight_invoice_events for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[]));

create function public.create_invoice_tax_rule(p_org uuid,p_name text,p_treatment text,p_rate numeric) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_name,''))) not between 2 and 100 or p_treatment not in ('forward_charge','reverse_charge','exempt') or p_rate is null or p_rate<0 or p_rate>100 or scale(p_rate)>2 or (p_treatment<>'forward_charge' and p_rate<>0) then raise exception 'Invalid tax rule'; end if;
 insert into public.invoice_tax_rules(organization_id,name,treatment,rate_percent,created_by) values(p_org,trim(p_name),p_treatment,p_rate,auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'invoice_tax_rule.created','invoice_tax_rule',v_id);
 return v_id;
end $$;
create function public.deactivate_invoice_tax_rule(p_org uuid,p_rule uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 update public.invoice_tax_rules set status='inactive' where organization_id=p_org and id=p_rule and status='active';
 if not found then raise exception 'Active tax rule required'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'invoice_tax_rule.deactivated','invoice_tax_rule',p_rule);
end $$;
create function public.create_freight_invoice(p_org uuid,p_customer uuid,p_lr_ids uuid[],p_tax_rule uuid,p_charges numeric,p_discount numeric,p_date date,p_due date,p_notes text default null,p_replaces uuid default null)
returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_rule public.invoice_tax_rules;v_lr public.lorry_receipts;v_lr_id uuid;v_trip uuid;v_customer uuid;v_trip_status text;v_subtotal numeric:=0;v_tax numeric;v_id uuid;v_count integer;begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if not exists(select 1 from public.customers where organization_id=p_org and id=p_customer and status='active') then raise exception 'Active customer required'; end if;
 select * into v_rule from public.invoice_tax_rules where organization_id=p_org and id=p_tax_rule and status='active';
 if not found then raise exception 'Active tax rule required'; end if;
 v_count:=coalesce(array_length(p_lr_ids,1),0);
 if v_count<1 or v_count>100 or (select count(distinct x) from unnest(p_lr_ids) x)<>v_count then raise exception 'Distinct LRs required'; end if;
 if p_charges is null or p_charges<0 or scale(p_charges)>2 or p_discount is null or p_discount<0 or scale(p_discount)>2 or p_date is null or p_date>current_date+1 or p_date<current_date-365 or p_due is null or p_due<p_date or p_due>p_date+3650 or length(coalesce(p_notes,''))>1000 then raise exception 'Invalid invoice values'; end if;
 if p_replaces is not null and not exists(select 1 from public.freight_invoices where organization_id=p_org and id=p_replaces and customer_id=p_customer and status='cancelled') then raise exception 'Cancelled invoice replacement required'; end if;
 for v_lr_id in select x from unnest(p_lr_ids) x order by x loop
  select * into v_lr from public.lorry_receipts where organization_id=p_org and id=v_lr_id for update;
  if not found or v_lr.status<>'issued' then raise exception 'Issued LR required'; end if;
  select a.trip_id,b.customer_id,t.status into v_trip,v_customer,v_trip_status from public.trip_bookings a join public.bookings b on b.organization_id=a.organization_id and b.id=a.booking_id join public.trips t on t.organization_id=a.organization_id and t.id=a.trip_id where a.organization_id=p_org and a.id=v_lr.trip_booking_id and a.status='active';
  if v_trip is null or v_customer is distinct from p_customer or v_trip_status not in ('delivered','pod_verified','settled','closed') then raise exception 'Delivered LR must belong to customer'; end if;
  if exists(select 1 from public.freight_invoice_lines where organization_id=p_org and lorry_receipt_id=v_lr_id and status='active') then raise exception 'LR already invoiced'; end if;
  v_subtotal:=v_subtotal+v_lr.freight_amount;
 end loop;
 if p_discount>v_subtotal+p_charges then raise exception 'Discount exceeds charges'; end if;
 v_tax:=case when v_rule.treatment='forward_charge' then round((v_subtotal+p_charges-p_discount)*v_rule.rate_percent/100,2) else 0 end;
 if v_subtotal+p_charges-p_discount+v_tax<=0 then raise exception 'Invoice total must be positive'; end if;
 insert into public.freight_invoices(organization_id,invoice_number,customer_id,tax_rule_id,tax_rule_name,tax_treatment,tax_rate_percent,invoice_date,due_date,subtotal,additional_charges,discount,tax_amount,notes,replaces_invoice_id,created_by)
 values(p_org,public.next_tenant_number(p_org,'invoice'),p_customer,p_tax_rule,v_rule.name,v_rule.treatment,v_rule.rate_percent,p_date,p_due,v_subtotal,p_charges,p_discount,v_tax,nullif(trim(p_notes),''),p_replaces,auth.uid()) returning id into v_id;
 for v_lr_id in select x from unnest(p_lr_ids) x order by x loop
  select * into v_lr from public.lorry_receipts where organization_id=p_org and id=v_lr_id;
  select trip_id into v_trip from public.trip_bookings where organization_id=p_org and id=v_lr.trip_booking_id;
  insert into public.freight_invoice_lines(organization_id,invoice_id,lorry_receipt_id,trip_id,description,amount)
  values(p_org,v_id,v_lr_id,v_trip,'Freight '||v_lr.lr_number||' · '||v_lr.origin||' to '||v_lr.destination,v_lr.freight_amount);
 end loop;
 insert into public.freight_invoice_events(organization_id,invoice_id,action,actor_id) values(p_org,v_id,'drafted',auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'invoice.drafted','freight_invoice',v_id);
 return v_id;
end $$;
create function public.issue_freight_invoice(p_org uuid,p_invoice uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 update public.freight_invoices set status='issued',issued_by=auth.uid(),issued_at=now() where organization_id=p_org and id=p_invoice and status='draft';
 if not found then raise exception 'Draft invoice required'; end if;
 insert into public.freight_invoice_events(organization_id,invoice_id,action,actor_id) values(p_org,p_invoice,'issued',auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'invoice.issued','freight_invoice',p_invoice);
end $$;
create function public.cancel_freight_invoice(p_org uuid,p_invoice uuid,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_invoice public.freight_invoices;begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid cancellation reason'; end if;
 select * into v_invoice from public.freight_invoices where organization_id=p_org and id=p_invoice for update;
 if not found or v_invoice.status not in ('draft','issued') then raise exception 'Open invoice required'; end if;
 update public.freight_invoices set status='cancelled',cancel_reason=trim(p_reason),cancelled_by=auth.uid(),cancelled_at=now() where id=p_invoice;
 update public.freight_invoice_lines set status='voided' where organization_id=p_org and invoice_id=p_invoice and status='active';
 insert into public.freight_invoice_events(organization_id,invoice_id,action,actor_id,details) values(p_org,p_invoice,'cancelled',auth.uid(),jsonb_build_object('reason',trim(p_reason)));
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'invoice.cancelled','freight_invoice',p_invoice);
end $$;
revoke all on function public.create_invoice_tax_rule(uuid,text,text,numeric),public.deactivate_invoice_tax_rule(uuid,uuid),public.create_freight_invoice(uuid,uuid,uuid[],uuid,numeric,numeric,date,date,text,uuid),public.issue_freight_invoice(uuid,uuid),public.cancel_freight_invoice(uuid,uuid,text) from public,anon;
grant execute on function public.create_invoice_tax_rule(uuid,text,text,numeric),public.deactivate_invoice_tax_rule(uuid,uuid),public.create_freight_invoice(uuid,uuid,uuid[],uuid,numeric,numeric,date,date,text,uuid),public.issue_freight_invoice(uuid,uuid),public.cancel_freight_invoice(uuid,uuid,text) to authenticated;
