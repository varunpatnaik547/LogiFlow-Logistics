-- Driver settlement statements use numeric money and serialize input changes on the trip row.
create table public.driver_settlements (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, trip_id uuid not null, driver_id uuid not null,
 eligible_expenses numeric(17,2) not null check(eligible_expenses>=0), advances numeric(17,2) not null check(advances>=0),
 opening_balance numeric(17,2) generated always as (eligible_expenses-advances) stored,
 status text not null default 'draft' check(status in ('draft','approved')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 approved_by uuid references auth.users(id), approved_at timestamptz,
 unique(organization_id,id), unique(organization_id,trip_id),
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 foreign key(organization_id,driver_id) references public.drivers(organization_id,id) on delete restrict,
 check ((status='draft' and approved_by is null and approved_at is null) or (status='approved' and approved_by is not null and approved_at is not null))
);
create index driver_settlements_org_status_idx on public.driver_settlements(organization_id,status,created_at desc);
create table public.driver_settlement_transfers (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, settlement_id uuid not null,
 direction text not null check(direction in ('reimbursement','repayment')),
 amount numeric(15,2) not null check(amount>0 and amount<=1000000),
 payment_date date not null, payment_method text not null check(payment_method in ('cash','upi','bank_transfer','cheque')),
 reference text not null check(length(trim(reference)) between 3 and 100),
 status text not null default 'recorded' check(status in ('recorded','reversed')),
 reversal_reason text check(length(reversal_reason) between 5 and 500),
 reversed_by uuid references auth.users(id), reversed_at timestamptz,
 recorded_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,reference),
 foreign key(organization_id,settlement_id) references public.driver_settlements(organization_id,id) on delete restrict,
 check ((status='recorded' and reversal_reason is null and reversed_by is null and reversed_at is null)
 or (status='reversed' and reversal_reason is not null and reversed_by is not null and reversed_at is not null))
);
create index driver_settlement_transfers_settlement_idx on public.driver_settlement_transfers(organization_id,settlement_id,created_at);

alter table public.driver_settlements enable row level security;
alter table public.driver_settlement_transfers enable row level security;
revoke all on public.driver_settlements,public.driver_settlement_transfers from public,anon,authenticated;
grant select on public.driver_settlements,public.driver_settlement_transfers to authenticated;
create policy driver_settlements_read on public.driver_settlements for select to authenticated using (
 public.has_org_role(organization_id,array['owner','accountant']::public.member_role[]) or public.is_assigned_driver(organization_id,trip_id)
);
create policy driver_settlement_transfers_read on public.driver_settlement_transfers for select to authenticated using (
 exists(select 1 from public.driver_settlements s where s.organization_id=driver_settlement_transfers.organization_id and s.id=settlement_id and (public.has_org_role(s.organization_id,array['owner','accountant']::public.member_role[]) or public.is_assigned_driver(s.organization_id,s.trip_id)))
);
create view public.driver_settlement_balances with (security_invoker=true) as
 select s.id,s.organization_id,s.trip_id,s.driver_id,s.eligible_expenses,s.advances,s.opening_balance,s.status,
 coalesce(sum(t.amount) filter(where t.status='recorded'),0)::numeric(17,2) as transferred,
 (abs(s.opening_balance)-coalesce(sum(t.amount) filter(where t.status='recorded'),0))::numeric(17,2) as remaining
 from public.driver_settlements s left join public.driver_settlement_transfers t on t.organization_id=s.organization_id and t.settlement_id=s.id
 group by s.id;
revoke all on public.driver_settlement_balances from public,anon;
grant select on public.driver_settlement_balances to authenticated;

create function public.guard_driver_settlement_inputs() returns trigger language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_org uuid; v_trip uuid; begin
 if tg_op='DELETE' then v_org:=old.organization_id; v_trip:=old.trip_id;
 else v_org:=new.organization_id; v_trip:=new.trip_id; end if;
 if exists(select 1 from public.driver_settlements where organization_id=v_org and trip_id=v_trip) then raise exception 'Driver settlement already opened'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger trip_expenses_settlement_guard before insert or update or delete on public.trip_expenses for each row execute function public.guard_driver_settlement_inputs();
create trigger driver_advances_settlement_guard before insert or update or delete on public.driver_advances for each row execute function public.guard_driver_settlement_inputs();
revoke all on function public.guard_driver_settlement_inputs() from public,anon,authenticated;

-- Review locks the trip before the expense row, matching settlement creation and driver submission.
create or replace function public.review_trip_expense(p_org uuid,p_expense uuid,p_next text,p_reason text default null)
returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_expense public.trip_expenses; v_trip uuid; begin
 if not public.has_org_role(p_org,array['owner','operations_manager','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if p_next is null or p_next not in ('under_review','approved','rejected') or length(coalesce(p_reason,''))>500 or (p_next='rejected' and length(trim(coalesce(p_reason,'')))<5) then raise exception 'Invalid review'; end if;
 select trip_id into v_trip from public.trip_expenses where organization_id=p_org and id=p_expense;
 if v_trip is null then raise exception 'Expense unavailable'; end if;
 perform 1 from public.trips where organization_id=p_org and id=v_trip for update;
 select * into v_expense from public.trip_expenses where organization_id=p_org and id=p_expense for update;
 if not found or v_expense.status not in ('submitted','under_review') or v_expense.status=p_next or (v_expense.status='under_review' and p_next='under_review') then raise exception 'Invalid expense state'; end if;
 update public.trip_expenses set status=p_next where organization_id=p_org and id=p_expense;
 insert into public.trip_expense_reviews(organization_id,expense_id,from_status,to_status,reason,reviewed_by) values(p_org,p_expense,v_expense.status,p_next,nullif(trim(p_reason),''),auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),'expense.reviewed','trip_expense',p_expense,jsonb_build_object('from',v_expense.status,'to',p_next));
end $$;

create or replace function public.reverse_driver_advance(p_org uuid,p_advance uuid,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_trip uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid reversal reason'; end if;
 select trip_id into v_trip from public.driver_advances where organization_id=p_org and id=p_advance;
 if v_trip is null then raise exception 'Advance unavailable'; end if;
 perform 1 from public.trips where organization_id=p_org and id=v_trip for update;
 update public.driver_advances set status='reversed',reversal_reason=trim(p_reason),reversed_by=auth.uid(),reversed_at=now()
 where organization_id=p_org and id=p_advance and status='recorded';
 if not found then raise exception 'Recorded advance required'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'driver_advance.reversed','driver_advance',p_advance);
end $$;

create function public.open_driver_settlement(p_org uuid,p_trip uuid) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_trip public.trips; v_expenses numeric; v_advances numeric; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.driver_id is null or v_trip.status not in ('pod_verified','settled','closed') then raise exception 'POD-verified assigned trip required'; end if;
 if exists(select 1 from public.trip_expenses where organization_id=p_org and trip_id=p_trip and status in ('submitted','under_review')) then raise exception 'Unreviewed expenses remain'; end if;
 select coalesce(sum(amount),0) into v_expenses from public.trip_expenses where organization_id=p_org and trip_id=p_trip and driver_id=v_trip.driver_id and status='approved' and payment_method<>'company_account';
 select coalesce(sum(amount),0) into v_advances from public.driver_advances where organization_id=p_org and trip_id=p_trip and driver_id=v_trip.driver_id and status='recorded';
 insert into public.driver_settlements(organization_id,trip_id,driver_id,eligible_expenses,advances,created_by) values(p_org,p_trip,v_trip.driver_id,v_expenses,v_advances,auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'driver_settlement.opened','driver_settlement',v_id);
 return v_id;
end $$;

create function public.record_driver_settlement_transfer(p_org uuid,p_settlement uuid,p_direction text,p_amount numeric,p_date date,p_method text,p_reference text)
returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_settlement public.driver_settlements; v_paid numeric; v_remaining numeric; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_settlement from public.driver_settlements where organization_id=p_org and id=p_settlement for update;
 if not found or v_settlement.status<>'draft' then raise exception 'Open settlement required'; end if;
 if p_amount is null or p_amount<=0 or p_amount>1000000 or scale(p_amount)>2 or p_date is null or p_date>current_date+1 or p_date<current_date-365 or p_method not in ('cash','upi','bank_transfer','cheque') or length(trim(coalesce(p_reference,''))) not between 3 and 100 then raise exception 'Invalid transfer'; end if;
 if (v_settlement.opening_balance>0 and p_direction<>'reimbursement') or (v_settlement.opening_balance<0 and p_direction<>'repayment') or v_settlement.opening_balance=0 then raise exception 'Invalid settlement direction'; end if;
 select coalesce(sum(amount),0) into v_paid from public.driver_settlement_transfers where organization_id=p_org and settlement_id=p_settlement and status='recorded';
 v_remaining:=abs(v_settlement.opening_balance)-v_paid;
 if p_amount>v_remaining then raise exception 'Transfer exceeds balance'; end if;
 insert into public.driver_settlement_transfers(organization_id,settlement_id,direction,amount,payment_date,payment_method,reference,recorded_by)
 values(p_org,p_settlement,p_direction,p_amount,p_date,p_method,trim(p_reference),auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'driver_settlement.transfer_recorded','driver_settlement_transfer',v_id);
 return v_id;
end $$;

create function public.reverse_driver_settlement_transfer(p_org uuid,p_transfer uuid,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_settlement uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid reversal reason'; end if;
 select settlement_id into v_settlement from public.driver_settlement_transfers where organization_id=p_org and id=p_transfer;
 if v_settlement is null then raise exception 'Transfer unavailable'; end if;
 perform 1 from public.driver_settlements where organization_id=p_org and id=v_settlement and status='draft' for update;
 if not found then raise exception 'Open settlement required'; end if;
 update public.driver_settlement_transfers set status='reversed',reversal_reason=trim(p_reason),reversed_by=auth.uid(),reversed_at=now() where organization_id=p_org and id=p_transfer and status='recorded';
 if not found then raise exception 'Recorded transfer required'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'driver_settlement.transfer_reversed','driver_settlement_transfer',p_transfer);
end $$;

create function public.approve_driver_settlement(p_org uuid,p_settlement uuid) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_settlement public.driver_settlements; v_paid numeric; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_settlement from public.driver_settlements where organization_id=p_org and id=p_settlement for update;
 if not found or v_settlement.status<>'draft' then raise exception 'Open settlement required'; end if;
 select coalesce(sum(amount),0) into v_paid from public.driver_settlement_transfers where organization_id=p_org and settlement_id=p_settlement and status='recorded';
 if v_paid<>abs(v_settlement.opening_balance) then raise exception 'Settlement balance remains'; end if;
 update public.driver_settlements set status='approved',approved_by=auth.uid(),approved_at=now() where id=p_settlement;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'driver_settlement.approved','driver_settlement',p_settlement);
end $$;
revoke all on function public.open_driver_settlement(uuid,uuid),public.record_driver_settlement_transfer(uuid,uuid,text,numeric,date,text,text),public.reverse_driver_settlement_transfer(uuid,uuid,text),public.approve_driver_settlement(uuid,uuid) from public,anon;
grant execute on function public.open_driver_settlement(uuid,uuid),public.record_driver_settlement_transfer(uuid,uuid,text,numeric,date,text,text),public.reverse_driver_settlement_transfer(uuid,uuid,text),public.approve_driver_settlement(uuid,uuid) to authenticated;
