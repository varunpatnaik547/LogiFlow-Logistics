select 'phase5_tables' as check_name, count(*) as actual, 2 as expected from information_schema.tables where table_schema='public' and table_name in ('trip_expense_reviews','driver_advances')
union all
select 'phase5_rls' as check_name, count(*) as actual, 2 as expected from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('trip_expense_reviews','driver_advances') and c.relrowsecurity
union all
select 'phase5_read_policies' as check_name, count(*) as actual, 2 as expected from pg_policies where schemaname='public' and tablename in ('trip_expense_reviews','driver_advances') and cmd='SELECT'
union all
select 'phase5_composite_fks' as check_name, count(*) as actual, 3 as expected from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_namespace n on n.oid=t.relnamespace where n.nspname='public' and t.relname in ('trip_expense_reviews','driver_advances') and c.contype='f' and array_length(c.conkey,1)=2
union all
select 'phase5_rpc' as check_name, count(*) as actual, 3 as expected from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('review_trip_expense','record_driver_advance','reverse_driver_advance')
union all
select 'phase5_direct_writes' as check_name, count(*) as actual, 0 as expected from information_schema.role_table_grants where table_schema='public' and table_name in ('trip_expense_reviews','driver_advances') and grantee='authenticated' and privilege_type in ('INSERT','UPDATE','DELETE');
