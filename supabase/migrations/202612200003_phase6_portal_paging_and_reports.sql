-- Paginated customer snapshots and bounded fleet utilization on the development project.
create function public.customer_portal_shipments_page(p_org uuid,p_limit integer,p_offset integer)
 returns table(booking_id uuid,booking_number text,booking_date date,booking_status text,origin text,destination text,expected_delivery date,
 trip_number text,trip_status text,planned_arrival timestamptz,lr_id uuid,lr_number text,pod_id uuid)
 language plpgsql stable security definer set search_path=pg_catalog,extensions as $$
 begin
 if p_limit not between 1 and 51 or p_offset not between 0 and 50000 then raise exception 'Invalid page'; end if;
 return query select b.id,b.booking_number,b.booking_date,b.status,b.pickup_address,b.delivery_address,b.expected_delivery,
 t.trip_number,t.status,t.planned_arrival,lr.id,lr.lr_number,p.id
 from public.customer_account_links l join public.bookings b on b.organization_id=l.organization_id and b.customer_id=l.customer_id
 left join public.trip_bookings a on a.organization_id=b.organization_id and a.booking_id=b.id and a.status='active'
 left join public.trips t on t.organization_id=a.organization_id and t.id=a.trip_id
 left join public.lorry_receipts lr on lr.organization_id=a.organization_id and lr.trip_booking_id=a.id and lr.status='issued'
 left join public.proof_of_delivery p on p.organization_id=a.organization_id and p.trip_booking_id=a.id and p.status='verified'
 where l.organization_id=p_org and l.user_id=auth.uid() and public.has_org_role(p_org,array['customer']::public.member_role[])
 order by b.booking_date desc,b.id,a.id limit p_limit offset p_offset;
 end $$;

create function public.customer_portal_invoices_page(p_org uuid,p_limit integer,p_offset integer)
 returns table(invoice_id uuid,invoice_number text,invoice_date date,due_date date,total numeric,amount_paid numeric,credit_total numeric,outstanding numeric,display_status text)
 language plpgsql stable security definer set search_path=pg_catalog,extensions as $$
 begin
 if p_limit not between 1 and 51 or p_offset not between 0 and 50000 then raise exception 'Invalid page'; end if;
 return query select v.id,v.invoice_number,v.invoice_date,v.due_date,v.total,v.amount_paid,v.credit_total,v.outstanding,v.display_status
 from public.customer_account_links l join public.invoice_balances v on v.organization_id=l.organization_id and v.customer_id=l.customer_id
 where l.organization_id=p_org and l.user_id=auth.uid() and v.status='issued'
 and public.has_org_role(p_org,array['customer']::public.member_role[])
 order by v.invoice_date desc,v.id limit p_limit offset p_offset;
 end $$;

create function public.customer_portal_payments_page(p_org uuid,p_limit integer,p_offset integer)
 returns table(payment_id uuid,payment_date date,amount numeric,allocated numeric,unallocated numeric,payment_method text,reference text)
 language plpgsql stable security definer set search_path=pg_catalog,extensions as $$
 begin
 if p_limit not between 1 and 51 or p_offset not between 0 and 50000 then raise exception 'Invalid page'; end if;
 return query select v.id,v.payment_date,v.amount,v.allocated,v.unallocated,v.payment_method,v.reference
 from public.customer_account_links l join public.customer_payment_balances v on v.organization_id=l.organization_id and v.customer_id=l.customer_id
 where l.organization_id=p_org and l.user_id=auth.uid() and v.status='recorded'
 and public.has_org_role(p_org,array['customer']::public.member_role[])
 order by v.payment_date desc,v.id limit p_limit offset p_offset;
 end $$;

create function public.customer_invoice_pdf_data(p_org uuid,p_invoice uuid) returns jsonb
 language sql stable security definer set search_path=pg_catalog,extensions as $$
 select jsonb_build_object(
  'invoice_number',v.invoice_number,'invoice_date',v.invoice_date,'due_date',v.due_date,
  'subtotal',v.subtotal,'additional_charges',v.additional_charges,'discount',v.discount,
  'tax_amount',v.tax_amount,'total',v.total,'amount_paid',v.amount_paid,'credit_total',v.credit_total,
  'outstanding',v.outstanding,'display_status',v.display_status,
  'customer_name',c.company_name,'organization_name',o.name,
  'lines',coalesce((select jsonb_agg(jsonb_build_object('description',li.description,'amount',li.amount) order by li.created_at,li.id)
   from public.freight_invoice_lines li where li.organization_id=v.organization_id and li.invoice_id=v.id and li.status='active'),'[]'::jsonb)
 ) from public.customer_account_links l
 join public.invoice_balances v on v.organization_id=l.organization_id and v.customer_id=l.customer_id and v.id=p_invoice and v.status='issued'
 join public.customers c on c.organization_id=v.organization_id and c.id=v.customer_id
 join public.organizations o on o.id=v.organization_id
 where l.organization_id=p_org and l.user_id=auth.uid()
 and public.has_org_role(p_org,array['customer']::public.member_role[]) limit 1 $$;

create function public.report_fleet_utilization(p_org uuid,p_from date,p_to date,p_limit integer,p_offset integer)
 returns table(vehicle_id uuid,registration_number text,trip_count bigint,scheduled_hours numeric,utilization_percent numeric)
 language plpgsql stable security definer set search_path=pg_catalog,extensions as $$
 begin
 if not public.has_org_role(p_org,array['owner','operations_manager','accountant']::public.member_role[])
 or p_from is null or p_to is null or p_to<p_from or p_to>p_from+365 or p_limit not between 1 and 5000 or p_offset not between 0 and 50000
 then raise exception 'Forbidden or invalid fleet range'; end if;
 return query select v.id,v.registration_number,count(t.id),
 coalesce(round(sum(extract(epoch from least(t.planned_arrival,(p_to+1)::timestamp at time zone 'Asia/Kolkata')-
 greatest(t.planned_departure,p_from::timestamp at time zone 'Asia/Kolkata'))/3600)::numeric,2),0)::numeric,
 coalesce(round(100*sum(extract(epoch from least(t.planned_arrival,(p_to+1)::timestamp at time zone 'Asia/Kolkata')-
 greatest(t.planned_departure,p_from::timestamp at time zone 'Asia/Kolkata')))/
 extract(epoch from ((p_to+1)::timestamp at time zone 'Asia/Kolkata')-(p_from::timestamp at time zone 'Asia/Kolkata')),2),0)::numeric
 from public.vehicles v left join public.trips t on t.organization_id=v.organization_id and t.vehicle_id=v.id
 and t.status not in ('draft','cancelled') and t.planned_departure<((p_to+1)::timestamp at time zone 'Asia/Kolkata')
 and t.planned_arrival>(p_from::timestamp at time zone 'Asia/Kolkata')
 where v.organization_id=p_org group by v.id,v.registration_number order by v.registration_number,v.id limit p_limit offset p_offset;
 end $$;

revoke all on function public.customer_portal_shipments_page(uuid,integer,integer),public.customer_portal_invoices_page(uuid,integer,integer),public.customer_portal_payments_page(uuid,integer,integer),public.customer_invoice_pdf_data(uuid,uuid),public.report_fleet_utilization(uuid,date,date,integer,integer) from public,anon;
grant execute on function public.customer_portal_shipments_page(uuid,integer,integer),public.customer_portal_invoices_page(uuid,integer,integer),public.customer_portal_payments_page(uuid,integer,integer),public.customer_invoice_pdf_data(uuid,uuid),public.report_fleet_utilization(uuid,date,date,integer,integer) to authenticated;
