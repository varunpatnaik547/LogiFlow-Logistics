-- Customer receipts, allocations and credit notes remain append-only financial history.
create table public.customer_payments (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id) on delete restrict,
 customer_id uuid not null,amount numeric(17,2) not null check(amount>0 and amount<=10000000),
 payment_date date not null,payment_method text not null check(payment_method in ('cash','upi','bank_transfer','cheque')),
 reference text not null check(length(trim(reference)) between 3 and 100),transaction_reference text check(length(transaction_reference)<=160),
 notes text check(length(notes)<=1000),status text not null default 'recorded' check(status in ('recorded','reversed')),
 reversal_reason text check(length(reversal_reason) between 5 and 500),reversed_by uuid references auth.users(id),reversed_at timestamptz,
 recorded_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,reference),
 foreign key(organization_id,customer_id) references public.customers(organization_id,id) on delete restrict,
 check((status='recorded' and reversal_reason is null and reversed_by is null and reversed_at is null)
 or (status='reversed' and reversal_reason is not null and reversed_by is not null and reversed_at is not null))
);
create index customer_payments_customer_idx on public.customer_payments(organization_id,customer_id,payment_date desc);
create table public.payment_allocations (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,payment_id uuid not null,invoice_id uuid not null,
 amount numeric(17,2) not null check(amount>0 and amount<=10000000),status text not null default 'active' check(status in ('active','reversed')),
 reversal_reason text check(length(reversal_reason) between 5 and 500),reversed_at timestamptz,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),unique(organization_id,id),
 foreign key(organization_id,payment_id) references public.customer_payments(organization_id,id) on delete restrict,
 foreign key(organization_id,invoice_id) references public.freight_invoices(organization_id,id) on delete restrict,
 check((status='active' and reversal_reason is null and reversed_at is null) or (status='reversed' and reversal_reason is not null and reversed_at is not null))
);
create unique index payment_allocations_active_pair_idx on public.payment_allocations(organization_id,payment_id,invoice_id) where status='active';
create index payment_allocations_invoice_idx on public.payment_allocations(organization_id,invoice_id,status);
create table public.invoice_credit_notes (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,invoice_id uuid not null,customer_id uuid not null,
 credit_number text not null,credit_date date not null,amount numeric(17,2) not null check(amount>0 and amount<=10000000),
 reason text not null check(length(trim(reason)) between 5 and 500),status text not null default 'issued' check(status in ('issued','reversed')),
 reversal_reason text check(length(reversal_reason) between 5 and 500),reversed_by uuid references auth.users(id),reversed_at timestamptz,
 issued_by uuid not null references auth.users(id),issued_at timestamptz not null default now(),unique(organization_id,id),unique(organization_id,credit_number),
 foreign key(organization_id,invoice_id) references public.freight_invoices(organization_id,id) on delete restrict,
 foreign key(organization_id,customer_id) references public.customers(organization_id,id) on delete restrict,
 check((status='issued' and reversal_reason is null and reversed_by is null and reversed_at is null)
 or (status='reversed' and reversal_reason is not null and reversed_by is not null and reversed_at is not null))
);
create index invoice_credit_notes_invoice_idx on public.invoice_credit_notes(organization_id,invoice_id,status);
do $$ declare t text; begin foreach t in array array['customer_payments','payment_allocations','invoice_credit_notes'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop; end $$;
create policy customer_payments_read on public.customer_payments for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[]));
create policy payment_allocations_read on public.payment_allocations for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[]));
create policy invoice_credit_notes_read on public.invoice_credit_notes for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[]));
create view public.invoice_balances with(security_invoker=true) as
select i.id,i.organization_id,i.invoice_number,i.customer_id,i.invoice_date,i.due_date,i.subtotal,i.additional_charges,i.discount,i.tax_amount,i.tax_treatment,i.tax_rate_percent,i.total,i.status,
 coalesce(p.amount_paid,0)::numeric(17,2) as amount_paid,coalesce(c.credit_total,0)::numeric(17,2) as credit_total,
 greatest(i.total-coalesce(p.amount_paid,0)-coalesce(c.credit_total,0),0)::numeric(17,2) as outstanding,
 case when i.status='draft' then 'draft' when i.status='cancelled' then 'cancelled'
 when i.total-coalesce(p.amount_paid,0)-coalesce(c.credit_total,0)=0 then 'paid'
 when i.due_date<current_date then 'overdue'
 when coalesce(p.amount_paid,0)>0 then 'partially_paid' else 'issued' end as display_status
from public.freight_invoices i
left join lateral(select sum(a.amount) as amount_paid from public.payment_allocations a join public.customer_payments cp on cp.organization_id=a.organization_id and cp.id=a.payment_id where a.organization_id=i.organization_id and a.invoice_id=i.id and a.status='active' and cp.status='recorded') p on true
left join lateral(select sum(amount) as credit_total from public.invoice_credit_notes c where c.organization_id=i.organization_id and c.invoice_id=i.id and c.status='issued') c on true;
revoke all on public.invoice_balances from public,anon;
grant select on public.invoice_balances to authenticated;

create function public.record_customer_payment(p_org uuid,p_customer uuid,p_amount numeric,p_date date,p_method text,p_reference text,p_transaction_reference text default null,p_notes text default null) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_id uuid;begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if not exists(select 1 from public.customers where organization_id=p_org and id=p_customer and status='active') then raise exception 'Active customer required'; end if;
 if p_amount is null or p_amount<=0 or p_amount>10000000 or scale(p_amount)>2 or p_date is null or p_date>current_date+1 or p_date<current_date-365 or p_method not in ('cash','upi','bank_transfer','cheque') or length(trim(coalesce(p_reference,''))) not between 3 and 100 or length(coalesce(p_transaction_reference,''))>160 or length(coalesce(p_notes,''))>1000 then raise exception 'Invalid payment'; end if;
 insert into public.customer_payments(organization_id,customer_id,amount,payment_date,payment_method,reference,transaction_reference,notes,recorded_by)
 values(p_org,p_customer,p_amount,p_date,p_method,trim(p_reference),nullif(trim(p_transaction_reference),''),nullif(trim(p_notes),''),auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'customer_payment.recorded','customer_payment',v_id);
 return v_id;
end $$;
create function public.allocate_customer_payment(p_org uuid,p_payment uuid,p_invoice uuid,p_amount numeric) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_payment public.customer_payments;v_invoice public.freight_invoices;v_payment_allocated numeric;v_invoice_paid numeric;v_credited numeric;v_id uuid;begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_payment from public.customer_payments where organization_id=p_org and id=p_payment for update;
 if not found or v_payment.status<>'recorded' then raise exception 'Recorded payment required'; end if;
 select * into v_invoice from public.freight_invoices where organization_id=p_org and id=p_invoice for update;
 if not found or v_invoice.status<>'issued' or v_invoice.customer_id<>v_payment.customer_id then raise exception 'Issued invoice for same customer required'; end if;
 if p_amount is null or p_amount<=0 or p_amount>10000000 or scale(p_amount)>2 then raise exception 'Invalid allocation amount'; end if;
 select coalesce(sum(amount),0) into v_payment_allocated from public.payment_allocations where organization_id=p_org and payment_id=p_payment and status='active';
 select coalesce(sum(amount),0) into v_invoice_paid from public.payment_allocations where organization_id=p_org and invoice_id=p_invoice and status='active';
 select coalesce(sum(amount),0) into v_credited from public.invoice_credit_notes where organization_id=p_org and invoice_id=p_invoice and status='issued';
 if p_amount>v_payment.amount-v_payment_allocated or p_amount>v_invoice.total-v_invoice_paid-v_credited then raise exception 'Allocation exceeds available balance'; end if;
 insert into public.payment_allocations(organization_id,payment_id,invoice_id,amount,created_by) values(p_org,p_payment,p_invoice,p_amount,auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'customer_payment.allocated','payment_allocation',v_id);
 return v_id;
end $$;
create function public.reverse_customer_payment(p_org uuid,p_payment uuid,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid reversal reason'; end if;
 update public.customer_payments set status='reversed',reversal_reason=trim(p_reason),reversed_by=auth.uid(),reversed_at=now() where organization_id=p_org and id=p_payment and status='recorded';
 if not found then raise exception 'Recorded payment required'; end if;
 update public.payment_allocations set status='reversed',reversal_reason='Payment reversed: '||trim(p_reason),reversed_at=now() where organization_id=p_org and payment_id=p_payment and status='active';
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'customer_payment.reversed','customer_payment',p_payment);
end $$;
create function public.issue_invoice_credit_note(p_org uuid,p_invoice uuid,p_amount numeric,p_date date,p_reason text) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_invoice public.freight_invoices;v_paid numeric;v_credited numeric;v_id uuid;begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if p_amount is null or p_amount<=0 or p_amount>10000000 or scale(p_amount)>2 or p_date is null or p_date>current_date+1 or p_date<current_date-365 or length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid credit note'; end if;
 select * into v_invoice from public.freight_invoices where organization_id=p_org and id=p_invoice for update;
 if not found or v_invoice.status<>'issued' then raise exception 'Issued invoice required'; end if;
 select coalesce(sum(amount),0) into v_paid from public.payment_allocations where organization_id=p_org and invoice_id=p_invoice and status='active';
 select coalesce(sum(amount),0) into v_credited from public.invoice_credit_notes where organization_id=p_org and invoice_id=p_invoice and status='issued';
 if p_amount>v_invoice.total-v_paid-v_credited then raise exception 'Credit exceeds outstanding invoice'; end if;
 insert into public.invoice_credit_notes(organization_id,invoice_id,customer_id,credit_number,credit_date,amount,reason,issued_by)
 values(p_org,p_invoice,v_invoice.customer_id,public.next_tenant_number(p_org,'credit_note'),p_date,p_amount,trim(p_reason),auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'invoice.credit_issued','invoice_credit_note',v_id);
 return v_id;
end $$;
create function public.reverse_invoice_credit_note(p_org uuid,p_credit uuid,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_invoice uuid;begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid credit reversal reason'; end if;
 select invoice_id into v_invoice from public.invoice_credit_notes where organization_id=p_org and id=p_credit;
 if v_invoice is null then raise exception 'Credit note unavailable'; end if;
 perform 1 from public.freight_invoices where organization_id=p_org and id=v_invoice and status='issued' for update;
 if not found then raise exception 'Issued invoice required'; end if;
 update public.invoice_credit_notes set status='reversed',reversal_reason=trim(p_reason),reversed_by=auth.uid(),reversed_at=now() where organization_id=p_org and id=p_credit and status='issued';
 if not found then raise exception 'Issued credit note required'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'invoice.credit_reversed','invoice_credit_note',p_credit);
end $$;

-- Issued invoices with active allocations or credit notes retain their legal history.
create or replace function public.cancel_freight_invoice(p_org uuid,p_invoice uuid,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_invoice public.freight_invoices;begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid cancellation reason'; end if;
 select * into v_invoice from public.freight_invoices where organization_id=p_org and id=p_invoice for update;
 if not found or v_invoice.status not in ('draft','issued') then raise exception 'Open invoice required'; end if;
 if exists(select 1 from public.payment_allocations where organization_id=p_org and invoice_id=p_invoice and status='active') or exists(select 1 from public.invoice_credit_notes where organization_id=p_org and invoice_id=p_invoice and status='issued') then raise exception 'Reverse allocations and credit notes before cancellation'; end if;
 update public.freight_invoices set status='cancelled',cancel_reason=trim(p_reason),cancelled_by=auth.uid(),cancelled_at=now() where id=p_invoice;
 update public.freight_invoice_lines set status='voided' where organization_id=p_org and invoice_id=p_invoice and status='active';
 insert into public.freight_invoice_events(organization_id,invoice_id,action,actor_id,details) values(p_org,p_invoice,'cancelled',auth.uid(),jsonb_build_object('reason',trim(p_reason)));
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'invoice.cancelled','freight_invoice',p_invoice);
end $$;
revoke all on function public.record_customer_payment(uuid,uuid,numeric,date,text,text,text,text),public.allocate_customer_payment(uuid,uuid,uuid,numeric),public.reverse_customer_payment(uuid,uuid,text),public.issue_invoice_credit_note(uuid,uuid,numeric,date,text),public.reverse_invoice_credit_note(uuid,uuid,text) from public,anon;
grant execute on function public.record_customer_payment(uuid,uuid,numeric,date,text,text,text,text),public.allocate_customer_payment(uuid,uuid,uuid,numeric),public.reverse_customer_payment(uuid,uuid,text),public.issue_invoice_credit_note(uuid,uuid,numeric,date,text),public.reverse_invoice_credit_note(uuid,uuid,text) to authenticated;
