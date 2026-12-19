-- Hired vehicle costs are separate from driver expenses and cash settlements.
create table public.vendor_hire_costs (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, trip_id uuid not null, vendor_id uuid not null,
 amount numeric(17,2) not null check(amount>0 and amount<=10000000),
 status text not null default 'agreed' check(status in ('agreed','voided')),
 notes text check(length(notes)<=1000), void_reason text check(length(void_reason) between 5 and 500),
 voided_by uuid references auth.users(id), voided_at timestamptz,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,trip_id),
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 foreign key(organization_id,vendor_id) references public.transport_vendors(organization_id,id) on delete restrict,
 check((status='agreed' and void_reason is null and voided_by is null and voided_at is null)
 or (status='voided' and void_reason is not null and voided_by is not null and voided_at is not null))
);
create index vendor_hire_costs_vendor_idx on public.vendor_hire_costs(organization_id,vendor_id,created_at desc);
create table public.vendor_settlements (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, hire_cost_id uuid not null,
 trip_id uuid not null, vendor_id uuid not null, agreed_cost numeric(17,2) not null check(agreed_cost>0),
 status text not null default 'draft' check(status in ('draft','approved')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 approved_by uuid references auth.users(id), approved_at timestamptz,
 unique(organization_id,id),unique(organization_id,hire_cost_id),unique(organization_id,trip_id),
 foreign key(organization_id,hire_cost_id) references public.vendor_hire_costs(organization_id,id) on delete restrict,
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 foreign key(organization_id,vendor_id) references public.transport_vendors(organization_id,id) on delete restrict,
 check((status='draft' and approved_by is null and approved_at is null) or (status='approved' and approved_by is not null and approved_at is not null))
);
create index vendor_settlements_vendor_idx on public.vendor_settlements(organization_id,vendor_id,created_at desc);
create table public.vendor_settlement_payments (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, settlement_id uuid not null,
 amount numeric(15,2) not null check(amount>0 and amount<=1000000),
 payment_date date not null, payment_method text not null check(payment_method in ('cash','upi','bank_transfer','cheque')),
 reference text not null check(length(trim(reference)) between 3 and 100),
 status text not null default 'recorded' check(status in ('recorded','reversed')),
 reversal_reason text check(length(reversal_reason) between 5 and 500),
 reversed_by uuid references auth.users(id), reversed_at timestamptz,
 recorded_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,reference),
 foreign key(organization_id,settlement_id) references public.vendor_settlements(organization_id,id) on delete restrict,
 check((status='recorded' and reversal_reason is null and reversed_by is null and reversed_at is null)
 or (status='reversed' and reversal_reason is not null and reversed_by is not null and reversed_at is not null))
);
create index vendor_settlement_payments_idx on public.vendor_settlement_payments(organization_id,settlement_id,created_at);
do $$ declare t text; begin foreach t in array array['vendor_hire_costs','vendor_settlements','vendor_settlement_payments'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop; end $$;
create policy vendor_hire_costs_read on public.vendor_hire_costs for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[]));
create policy vendor_settlements_read on public.vendor_settlements for select to authenticated using(public.has_org_role(organization_id,array['owner','accountant']::public.member_role[]));
create policy vendor_settlement_payments_read on public.vendor_settlement_payments for select to authenticated using(public.has_org_role(organization_id,array['owner','accountant']::public.member_role[]));
create view public.vendor_settlement_balances with(security_invoker=true) as
 select s.id,s.organization_id,s.trip_id,s.vendor_id,s.agreed_cost,s.status,
 coalesce(sum(p.amount) filter(where p.status='recorded'),0)::numeric(17,2) as paid,
 (s.agreed_cost-coalesce(sum(p.amount) filter(where p.status='recorded'),0))::numeric(17,2) as remaining
 from public.vendor_settlements s left join public.vendor_settlement_payments p on p.organization_id=s.organization_id and p.settlement_id=s.id
 group by s.id;
revoke all on public.vendor_settlement_balances from public,anon;
grant select on public.vendor_settlement_balances to authenticated;

create function public.record_vendor_hire_cost(p_org uuid,p_trip uuid,p_amount numeric,p_notes text default null) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_trip public.trips; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.vendor_id is null or v_trip.status in ('draft','scheduled','cancelled') then raise exception 'Assigned hired trip required'; end if;
 if p_amount is null or p_amount<=0 or p_amount>10000000 or scale(p_amount)>2 or length(coalesce(p_notes,''))>1000 then raise exception 'Invalid hire cost'; end if;
 insert into public.vendor_hire_costs(organization_id,trip_id,vendor_id,amount,notes,created_by) values(p_org,p_trip,v_trip.vendor_id,p_amount,nullif(trim(p_notes),''),auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'vendor_hire.recorded','vendor_hire_cost',v_id);
 return v_id;
end $$;
create function public.void_vendor_hire_cost(p_org uuid,p_cost uuid,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_trip uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid void reason'; end if;
 select trip_id into v_trip from public.vendor_hire_costs where organization_id=p_org and id=p_cost;
 if v_trip is null then raise exception 'Hire cost unavailable'; end if;
 perform 1 from public.trips where organization_id=p_org and id=v_trip for update;
 if exists(select 1 from public.vendor_settlements where organization_id=p_org and hire_cost_id=p_cost) then raise exception 'Settlement already opened'; end if;
 update public.vendor_hire_costs set status='voided',void_reason=trim(p_reason),voided_by=auth.uid(),voided_at=now() where organization_id=p_org and id=p_cost and status='agreed';
 if not found then raise exception 'Agreed hire cost required'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'vendor_hire.voided','vendor_hire_cost',p_cost);
end $$;
create function public.open_vendor_settlement(p_org uuid,p_cost uuid) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_cost public.vendor_hire_costs; v_trip public.trips; v_trip_id uuid; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select trip_id into v_trip_id from public.vendor_hire_costs where organization_id=p_org and id=p_cost;
 if v_trip_id is null then raise exception 'Hire cost unavailable'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=v_trip_id for update;
 select * into v_cost from public.vendor_hire_costs where organization_id=p_org and id=p_cost for update;
 if not found or v_cost.status<>'agreed' or v_trip.status not in ('pod_verified','settled','closed') or v_trip.vendor_id is distinct from v_cost.vendor_id then raise exception 'POD-verified hired trip and active cost required'; end if;
 insert into public.vendor_settlements(organization_id,hire_cost_id,trip_id,vendor_id,agreed_cost,created_by) values(p_org,p_cost,v_cost.trip_id,v_cost.vendor_id,v_cost.amount,auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'vendor_settlement.opened','vendor_settlement',v_id);
 return v_id;
end $$;
create function public.record_vendor_settlement_payment(p_org uuid,p_settlement uuid,p_amount numeric,p_date date,p_method text,p_reference text) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_settlement public.vendor_settlements; v_paid numeric; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_settlement from public.vendor_settlements where organization_id=p_org and id=p_settlement for update;
 if not found or v_settlement.status<>'draft' then raise exception 'Open vendor settlement required'; end if;
 if p_amount is null or p_amount<=0 or p_amount>1000000 or scale(p_amount)>2 or p_date is null or p_date>current_date+1 or p_date<current_date-365 or p_method not in ('cash','upi','bank_transfer','cheque') or length(trim(coalesce(p_reference,''))) not between 3 and 100 then raise exception 'Invalid vendor payment'; end if;
 select coalesce(sum(amount),0) into v_paid from public.vendor_settlement_payments where organization_id=p_org and settlement_id=p_settlement and status='recorded';
 if p_amount>v_settlement.agreed_cost-v_paid then raise exception 'Vendor payment exceeds balance'; end if;
 insert into public.vendor_settlement_payments(organization_id,settlement_id,amount,payment_date,payment_method,reference,recorded_by) values(p_org,p_settlement,p_amount,p_date,p_method,trim(p_reference),auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'vendor_settlement.payment_recorded','vendor_settlement_payment',v_id);
 return v_id;
end $$;
create function public.reverse_vendor_settlement_payment(p_org uuid,p_payment uuid,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_settlement uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid reversal reason'; end if;
 select settlement_id into v_settlement from public.vendor_settlement_payments where organization_id=p_org and id=p_payment;
 if v_settlement is null then raise exception 'Payment unavailable'; end if;
 perform 1 from public.vendor_settlements where organization_id=p_org and id=v_settlement and status='draft' for update;
 if not found then raise exception 'Open vendor settlement required'; end if;
 update public.vendor_settlement_payments set status='reversed',reversal_reason=trim(p_reason),reversed_by=auth.uid(),reversed_at=now() where organization_id=p_org and id=p_payment and status='recorded';
 if not found then raise exception 'Recorded payment required'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'vendor_settlement.payment_reversed','vendor_settlement_payment',p_payment);
end $$;
create function public.approve_vendor_settlement(p_org uuid,p_settlement uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_settlement public.vendor_settlements; v_paid numeric; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_settlement from public.vendor_settlements where organization_id=p_org and id=p_settlement for update;
 if not found or v_settlement.status<>'draft' then raise exception 'Open vendor settlement required'; end if;
 select coalesce(sum(amount),0) into v_paid from public.vendor_settlement_payments where organization_id=p_org and settlement_id=p_settlement and status='recorded';
 if v_paid<>v_settlement.agreed_cost then raise exception 'Vendor balance remains'; end if;
 update public.vendor_settlements set status='approved',approved_by=auth.uid(),approved_at=now() where id=p_settlement;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'vendor_settlement.approved','vendor_settlement',p_settlement);
end $$;
revoke all on function public.record_vendor_hire_cost(uuid,uuid,numeric,text),public.void_vendor_hire_cost(uuid,uuid,text),public.open_vendor_settlement(uuid,uuid),public.record_vendor_settlement_payment(uuid,uuid,numeric,date,text,text),public.reverse_vendor_settlement_payment(uuid,uuid,text),public.approve_vendor_settlement(uuid,uuid) from public,anon;
grant execute on function public.record_vendor_hire_cost(uuid,uuid,numeric,text),public.void_vendor_hire_cost(uuid,uuid,text),public.open_vendor_settlement(uuid,uuid),public.record_vendor_settlement_payment(uuid,uuid,numeric,date,text,text),public.reverse_vendor_settlement_payment(uuid,uuid,text),public.approve_vendor_settlement(uuid,uuid) to authenticated;
