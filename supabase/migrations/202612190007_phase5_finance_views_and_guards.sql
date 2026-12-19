-- Read-only financial balances and trip contribution, with invoiced-LR protection.
create view public.customer_payment_balances with(security_invoker=true) as
select p.id,p.organization_id,p.customer_id,p.amount,p.payment_date,p.payment_method,p.reference,p.transaction_reference,p.notes,p.status,p.reversal_reason,p.created_at,
 coalesce(sum(a.amount) filter(where a.status='active'),0)::numeric(17,2) as allocated,
 case when p.status='recorded' then (p.amount-coalesce(sum(a.amount) filter(where a.status='active'),0))::numeric(17,2) else 0::numeric(17,2) end as unallocated
from public.customer_payments p left join public.payment_allocations a on a.organization_id=p.organization_id and a.payment_id=p.id
group by p.id;
revoke all on public.customer_payment_balances from public,anon;
grant select on public.customer_payment_balances to authenticated;

-- A fully credited invoice has no outstanding balance but is not cash-paid.
create or replace view public.invoice_balances with(security_invoker=true) as
select i.id,i.organization_id,i.invoice_number,i.customer_id,i.invoice_date,i.due_date,i.subtotal,i.additional_charges,i.discount,i.tax_amount,i.tax_treatment,i.tax_rate_percent,i.total,i.status,
 coalesce(p.amount_paid,0)::numeric(17,2) as amount_paid,coalesce(c.credit_total,0)::numeric(17,2) as credit_total,
 greatest(i.total-coalesce(p.amount_paid,0)-coalesce(c.credit_total,0),0)::numeric(17,2) as outstanding,
 case when i.status='draft' then 'draft' when i.status='cancelled' then 'cancelled'
 when i.total-coalesce(p.amount_paid,0)-coalesce(c.credit_total,0)=0 and coalesce(c.credit_total,0)>0 then 'credited'
 when i.total-coalesce(p.amount_paid,0)-coalesce(c.credit_total,0)=0 then 'paid'
 when i.due_date<current_date then 'overdue'
 when coalesce(p.amount_paid,0)>0 then 'partially_paid' else 'issued' end as display_status
from public.freight_invoices i
left join lateral(select sum(a.amount) as amount_paid from public.payment_allocations a join public.customer_payments cp on cp.organization_id=a.organization_id and cp.id=a.payment_id where a.organization_id=i.organization_id and a.invoice_id=i.id and a.status='active' and cp.status='recorded') p on true
left join lateral(select sum(amount) as credit_total from public.invoice_credit_notes c where c.organization_id=i.organization_id and c.invoice_id=i.id and c.status='issued') c on true;

create view public.trip_contribution with(security_invoker=true) as
with booked as (
 select a.organization_id,a.trip_id,round(sum(b.estimated_freight*a.quantity/b.quantity),2)::numeric(17,2) as booked_revenue
 from public.trip_bookings a join public.bookings b on b.organization_id=a.organization_id and b.id=a.booking_id
 where a.status='active' group by a.organization_id,a.trip_id
), invoice_totals as (
 select i.id,i.organization_id,i.subtotal,i.additional_charges,i.discount,i.total,
 coalesce((select sum(c.amount) from public.invoice_credit_notes c where c.organization_id=i.organization_id and c.invoice_id=i.id and c.status='issued'),0) as credits,
 coalesce((select sum(a.amount) from public.payment_allocations a join public.customer_payments p on p.organization_id=a.organization_id and p.id=a.payment_id where a.organization_id=i.organization_id and a.invoice_id=i.id and a.status='active' and p.status='recorded'),0) as collected
 from public.freight_invoices i where i.status='issued'
), line_shares as (
 select l.organization_id,l.trip_id,
 case when i.subtotal>0 then l.amount/i.subtotal else 1::numeric/count(*) over(partition by i.organization_id,i.id) end as share,
 (i.subtotal+i.additional_charges-i.discount) as pretax,i.total,i.credits,i.collected
 from public.freight_invoice_lines l join invoice_totals i on i.organization_id=l.organization_id and i.id=l.invoice_id
 where l.status='active'
), invoiced as (
 select organization_id,trip_id,
 round(sum(share*pretax),2)::numeric(17,2) as invoiced_revenue,
 round(sum(share*(pretax-credits*pretax/nullif(total,0))),2)::numeric(17,2) as recognized_revenue,
 round(sum(share*collected*pretax/nullif(total,0)),2)::numeric(17,2) as collected_revenue
 from line_shares group by organization_id,trip_id
), expenses as (
 select organization_id,trip_id,sum(amount)::numeric(17,2) as direct_expenses from public.trip_expenses where status='approved' group by organization_id,trip_id
), hire as (
 select organization_id,trip_id,sum(amount)::numeric(17,2) as hired_vehicle_cost from public.vendor_hire_costs where status='agreed' group by organization_id,trip_id
)
select t.id as trip_id,t.organization_id,t.trip_number,t.branch_id,t.vehicle_id,t.driver_id,t.vendor_id,t.origin,t.destination,t.planned_departure,t.status,
 coalesce(b.booked_revenue,0)::numeric(17,2) as booked_revenue,
 coalesce(i.invoiced_revenue,0)::numeric(17,2) as invoiced_revenue,
 coalesce(i.recognized_revenue,0)::numeric(17,2) as recognized_revenue,
 coalesce(i.collected_revenue,0)::numeric(17,2) as collected_revenue,
 coalesce(e.direct_expenses,0)::numeric(17,2) as direct_expenses,
 coalesce(h.hired_vehicle_cost,0)::numeric(17,2) as hired_vehicle_cost,
 (coalesce(i.recognized_revenue,0)-coalesce(e.direct_expenses,0)-coalesce(h.hired_vehicle_cost,0))::numeric(17,2) as trip_contribution
from public.trips t left join booked b on b.organization_id=t.organization_id and b.trip_id=t.id
left join invoiced i on i.organization_id=t.organization_id and i.trip_id=t.id
left join expenses e on e.organization_id=t.organization_id and e.trip_id=t.id
left join hire h on h.organization_id=t.organization_id and h.trip_id=t.id;
revoke all on public.trip_contribution from public,anon;
grant select on public.trip_contribution to authenticated;

create function public.guard_invoiced_lr() returns trigger language plpgsql security definer set search_path=pg_catalog,extensions as $$
begin
 if (new.status is distinct from old.status or new.freight_amount is distinct from old.freight_amount)
 and exists(select 1 from public.freight_invoice_lines where organization_id=old.organization_id and lorry_receipt_id=old.id and status='active') then raise exception 'Invoiced LR cannot be cancelled or repriced'; end if;
 return new;
end $$;
create trigger lorry_receipts_invoice_guard before update on public.lorry_receipts for each row execute function public.guard_invoiced_lr();
revoke all on function public.guard_invoiced_lr() from public,anon,authenticated;

create function public.amend_vendor_hire_cost(p_org uuid,p_cost uuid,p_amount numeric,p_reason text) returns void language plpgsql security definer set search_path=pg_catalog,extensions as $$
declare v_cost public.vendor_hire_costs;v_trip uuid;begin
 if not public.has_org_role(p_org,array['owner','accountant']::public.member_role[]) then raise exception 'Forbidden'; end if;
 if p_amount is null or p_amount<=0 or p_amount>10000000 or scale(p_amount)>2 or length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Invalid cost amendment'; end if;
 select trip_id into v_trip from public.vendor_hire_costs where organization_id=p_org and id=p_cost;
 if v_trip is null then raise exception 'Hire cost unavailable'; end if;
 perform 1 from public.trips where organization_id=p_org and id=v_trip for update;
 select * into v_cost from public.vendor_hire_costs where organization_id=p_org and id=p_cost for update;
 if v_cost.status<>'agreed' or exists(select 1 from public.vendor_settlements where organization_id=p_org and hire_cost_id=p_cost) then raise exception 'Unsettled agreed cost required'; end if;
 update public.vendor_hire_costs set amount=p_amount where organization_id=p_org and id=p_cost;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id,details) values(p_org,auth.uid(),'vendor_hire.amended','vendor_hire_cost',p_cost,jsonb_build_object('old_amount',v_cost.amount,'new_amount',p_amount,'reason',trim(p_reason)));
end $$;
revoke all on function public.amend_vendor_hire_cost(uuid,uuid,numeric,text) from public,anon;
grant execute on function public.amend_vendor_hire_cost(uuid,uuid,numeric,text) to authenticated;
