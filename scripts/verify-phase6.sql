select 'customer_account_links' as object, c.relrowsecurity as rls_enabled,
 count(p.polname) as policy_count
from pg_class c join pg_namespace n on n.oid=c.relnamespace
left join pg_policy p on p.polrelid=c.oid
where n.nspname='public' and c.relname='customer_account_links'
group by c.relrowsecurity;

select proname, prosecdef as security_definer,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
 has_function_privilege('anon',p.oid,'EXECUTE') as anonymous_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and proname in
('link_customer_account','customer_portal_shipments','customer_portal_invoices','customer_can_download_lr','customer_verified_pod_path')
order by proname;

select schemaname,tablename,policyname from pg_policies
where (schemaname='public' and policyname in ('customer_account_links_select','lorry_receipts_customer_select'))
or (schemaname='storage' and policyname='customer_verified_pod_storage_read')
order by schemaname,tablename,policyname;

select has_table_privilege('authenticated','public.customer_account_links','INSERT') as direct_insert,
 has_table_privilege('authenticated','public.customer_account_links','UPDATE') as direct_update,
 has_table_privilege('authenticated','public.customer_account_links','DELETE') as direct_delete;
