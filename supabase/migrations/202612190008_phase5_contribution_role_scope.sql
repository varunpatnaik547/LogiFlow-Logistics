-- Finance role gate on trip contribution, including authorized driver trip rows.
create or replace view public.trip_contribution with(security_invoker=true) as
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
left join hire h on h.organization_id=t.organization_id and h.trip_id=t.id
where public.has_org_role(t.organization_id,array['owner','operations_manager','accountant']::public.member_role[]);
