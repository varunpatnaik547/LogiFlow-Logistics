-- Customer statement totals distinguish invoice receivables from unallocated receipts.
create view public.customer_finance_balances with(security_invoker=true) as
select c.organization_id,c.id as customer_id,c.company_name,
 coalesce(i.invoice_outstanding,0)::numeric(17,2) as invoice_outstanding,
 coalesce(p.unallocated_receipts,0)::numeric(17,2) as unallocated_receipts,
 (coalesce(i.invoice_outstanding,0)-coalesce(p.unallocated_receipts,0))::numeric(17,2) as net_receivable
from public.customers c
left join lateral(select sum(outstanding) as invoice_outstanding from public.invoice_balances i where i.organization_id=c.organization_id and i.customer_id=c.id and i.status='issued') i on true
left join lateral(select sum(unallocated) as unallocated_receipts from public.customer_payment_balances p where p.organization_id=c.organization_id and p.customer_id=c.id and p.status='recorded') p on true
where public.has_org_role(c.organization_id,array['owner','operations_manager','accountant']::public.member_role[]);
revoke all on public.customer_finance_balances from public,anon;
grant select on public.customer_finance_balances to authenticated;
