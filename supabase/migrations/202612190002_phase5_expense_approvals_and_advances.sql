-- Phase 5 opening slice: audited expense review and driver advances.
-- Apply only to the confirmed disposable development project after a dry run.
create table public.trip_expense_reviews (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, expense_id uuid not null,
 from_status text not null check (from_status in ('submitted','under_review')),
 to_status text not null check (to_status in ('under_review','approved','rejected')),
 reason text check (length(reason) <= 500), reviewed_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), unique (organization_id,id),
 foreign key (organization_id,expense_id) references public.trip_expenses(organization_id,id) on delete restrict,
 check (from_status <> to_status),
 check (to_status <> 'rejected' or length(trim(coalesce(reason,''))) >= 5)
);
create index trip_expense_reviews_expense_idx on public.trip_expense_reviews(organization_id,expense_id,created_at);

create table public.driver_advances (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, trip_id uuid not null, driver_id uuid not null,
 amount numeric(15,2) not null check(amount > 0 and amount <= 1000000),
 payment_date date not null, payment_method text not null check(payment_method in ('cash','upi','bank_transfer','cheque')),
 reference text not null check(length(trim(reference)) between 3 and 100),
 notes text check(length(notes) <= 1000),
 status text not null default 'recorded' check(status in ('recorded','reversed')),
 reversal_reason text check(length(reversal_reason) between 5 and 500),
 reversed_by uuid references auth.users(id), reversed_at timestamptz,
 recorded_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,reference),
 foreign key(organization_id,trip_id) references public.trips(organization_id,id) on delete restrict,
 foreign key(organization_id,driver_id) references public.drivers(organization_id,id) on delete restrict,
 check ((status='recorded' and reversal_reason is null and reversed_by is null and reversed_at is null)
 or (status='reversed' and reversal_reason is not null and reversed_by is not null and reversed_at is not null))
);
create index driver_advances_trip_idx on public.driver_advances(organization_id,trip_id,created_at);

alter table public.trip_expense_reviews enable row level security;
alter table public.driver_advances enable row level security;
revoke all on public.trip_expense_reviews,public.driver_advances from public,anon,authenticated;
grant select on public.trip_expense_reviews,public.driver_advances to authenticated;
create policy trip_expense_reviews_read on public.trip_expense_reviews for select to authenticated using (
 public.has_org_role(organization_id,array['owner','operations_manager','accountant']::public.member_role[])
 or exists(select 1 from public.trip_expenses e where e.organization_id=trip_expense_reviews.organization_id and e.id=expense_id and e.submitted_by=auth.uid() and public.is_assigned_driver(e.organization_id,e.trip_id))
);
create policy driver_advances_read on public.driver_advances for select to authenticated using (
 public.has_org_role(organization_id,array['owner','accountant']::public.member_role[])
 or public.is_assigned_driver(organization_id,trip_id)
);

create function public.review_trip_expense(p_org uuid,p_expense uuid,p_next text,p_reason text default null)
returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_expense public.trip_expenses; begin
 if not public.has_org_role(p_org,array['owner','operations_manager','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if p_next not in ('under_review','approved','rejected') or length(coalesce(p_reason,'')) > 500 or (p_next='rejected' and length(trim(coalesce(p_reason,''))) < 5) then raise exception 'Invalid review'; end if;
 select * into v_expense from public.trip_expenses where organization_id=p_org and id=p_expense for update;
 if not found or (v_expense.status='submitted' and p_next not in ('under_review','approved','rejected')) or (v_expense.status='under_review' and p_next not in ('approved','rejected')) or v_expense.status in ('approved','rejected') or v_expense.status=p_next then raise exception 'Invalid expense state'; end if;
 update public.trip_expenses set status=p_next where organization_id=p_org and id=p_expense;
 insert into public.trip_expense_reviews(organization_id,expense_id,from_status,to_status,reason,reviewed_by) values(p_org,p_expense,v_expense.status,p_next,nullif(trim(p_reason),''),auth.uid());
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),'expense.reviewed','trip_expense',p_expense,jsonb_build_object('from',v_expense.status,'to',p_next));
end $$;

create function public.record_driver_advance(p_org uuid,p_trip uuid,p_amount numeric,p_date date,p_method text,p_reference text,p_notes text default null)
returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_trip public.trips; v_id uuid; begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.driver_id is null or v_trip.status='cancelled' then raise exception 'Assigned trip required'; end if;
 if p_amount is null or p_amount<=0 or p_amount>1000000 or scale(p_amount)>2 or p_date is null or p_date>current_date+1 or p_date<current_date-365 or p_method not in ('cash','upi','bank_transfer','cheque') or length(trim(coalesce(p_reference,''))) not between 3 and 100 or length(coalesce(p_notes,''))>1000 then raise exception 'Invalid advance'; end if;
 insert into public.driver_advances(organization_id,trip_id,driver_id,amount,payment_date,payment_method,reference,notes,recorded_by)
 values(p_org,p_trip,v_trip.driver_id,p_amount,p_date,p_method,trim(p_reference),nullif(trim(p_notes),''),auth.uid()) returning id into v_id;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'driver_advance.recorded','driver_advance',v_id);
 return v_id;
end $$;

create function public.reverse_driver_advance(p_org uuid,p_advance uuid,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid reversal reason'; end if;
 update public.driver_advances set status='reversed',reversal_reason=trim(p_reason),reversed_by=auth.uid(),reversed_at=now()
 where organization_id=p_org and id=p_advance and status='recorded';
 if not found then raise exception 'Recorded advance required'; end if;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'driver_advance.reversed','driver_advance',p_advance);
end $$;
revoke all on function public.review_trip_expense(uuid,uuid,text,text),public.record_driver_advance(uuid,uuid,numeric,date,text,text,text),public.reverse_driver_advance(uuid,uuid,text) from public,anon;
grant execute on function public.review_trip_expense(uuid,uuid,text,text),public.record_driver_advance(uuid,uuid,numeric,date,text,text,text),public.reverse_driver_advance(uuid,uuid,text) to authenticated;
