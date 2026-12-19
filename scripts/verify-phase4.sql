with required_tables(name) as(values('vehicle_locations'),('trip_expenses'),('proof_of_delivery'),('driver_issues')),
required_functions(name) as(values('link_driver_user'),('is_assigned_driver'),('driver_transition_trip'),('record_driver_location'),('submit_driver_expense'),('submit_driver_pod'),('review_driver_pod'),('report_driver_issue'),('set_member_status'))
select
 (select coalesce(jsonb_agg(name),'[]'::jsonb) from required_tables where not exists(select 1 from pg_tables where schemaname='public' and tablename=name)) missing_tables,
 (select coalesce(jsonb_agg(t.name),'[]'::jsonb) from required_tables t join pg_class c on c.relname=t.name join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not c.relrowsecurity) rls_disabled,
 (select coalesce(jsonb_agg(name),'[]'::jsonb) from required_functions where not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=name)) missing_functions,
 (select count(*) from pg_policies where schemaname='public' and tablename in ('vehicle_locations','trip_expenses','proof_of_delivery','driver_issues')) phase4_read_policies,
 (select count(*) from pg_policies where schemaname='public' and policyname in ('trips_driver_select','trip_bookings_driver_select','bookings_driver_select','trip_stops_driver_select','trip_events_driver_select','lorry_receipts_driver_select','vehicles_driver_select')) assignment_read_policies,
 (select exists(select 1 from information_schema.columns where table_schema='public' and table_name='drivers' and column_name='auth_user_id')) driver_link_column,
 (select exists(select 1 from pg_indexes where schemaname='public' and indexname='drivers_org_auth_user_idx')) driver_link_index,
 (select count(*) from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'driver_evidence_%') evidence_storage_policies,
 (select count(*) from information_schema.role_table_grants where table_schema='public' and table_name in ('vehicle_locations','trip_expenses','proof_of_delivery','driver_issues') and grantee='authenticated' and privilege_type in ('INSERT','UPDATE','DELETE')) direct_write_grants,
 (select count(*) from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_namespace n on n.oid=t.relnamespace where n.nspname='public' and t.relname in ('vehicle_locations','trip_expenses','proof_of_delivery','driver_issues') and c.contype='f' and array_length(c.conkey,1)=2) composite_foreign_keys,
 (select public from storage.buckets where id='driver-evidence') bucket_public;
