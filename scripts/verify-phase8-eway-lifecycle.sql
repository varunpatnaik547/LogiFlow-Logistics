begin;
select set_config('phase8.eway.org',(
 select l.organization_id::text from public.lorry_receipts l
 join public.trip_bookings a on a.organization_id=l.organization_id and a.id=l.trip_booking_id
 join public.trips t on t.organization_id=a.organization_id and t.id=a.trip_id
 where l.status='issued' and t.status<>'cancelled' and l.vehicle_number ~ '^[A-Za-z0-9 -]{5,20}$'
  and not exists(select 1 from public.eway_bill_records r where r.organization_id=l.organization_id and r.lr_id=l.id)
  and exists(select 1 from public.organization_members m where m.organization_id=l.organization_id and m.role='owner' and m.status='active')
 limit 1),true);
select set_config('phase8.eway.lr',(
 select l.id::text from public.lorry_receipts l where l.organization_id=current_setting('phase8.eway.org')::uuid
  and l.status='issued' and not exists(select 1 from public.eway_bill_records r where r.organization_id=l.organization_id and r.lr_id=l.id)
 limit 1),true);
select set_config('request.jwt.claim.sub',(
 select m.user_id::text from public.organization_members m where m.organization_id=current_setting('phase8.eway.org')::uuid
  and m.role='owner' and m.status='active' limit 1),true);
set local role authenticated;
select set_config('phase8.eway.record',(
 select public.create_synthetic_eway_draft(l.organization_id,a.booking_id,l.id,a.trip_id,'TEST/PHASE8/LIFE',current_date,l.vehicle_number,120,gen_random_uuid())::text
 from public.lorry_receipts l join public.trip_bookings a on a.organization_id=l.organization_id and a.id=l.trip_booking_id
 where l.id=current_setting('phase8.eway.lr')::uuid),true);
select set_config('phase8.eway.gen1',gen_random_uuid()::text,true);
select public.request_synthetic_eway_action(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'generate',current_setting('phase8.eway.gen1')::uuid);
reset role;
select public.apply_synthetic_eway_result(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'generate',current_setting('phase8.eway.gen1')::uuid,false);
do $$ begin if (select status from public.eway_bill_records where id=current_setting('phase8.eway.record')::uuid)<>'generation_failed' then raise exception 'Generation failure state missing'; end if; end $$;
set local role authenticated;
select set_config('phase8.eway.gen2',gen_random_uuid()::text,true);
select public.request_synthetic_eway_action(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'generate',current_setting('phase8.eway.gen2')::uuid);
reset role;
select set_config('phase8.eway.valid1',(now()+interval '1 day')::text,true);
select public.apply_synthetic_eway_result(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'generate',current_setting('phase8.eway.gen2')::uuid,true,'TEST-EWB-SYNTH-000001',current_setting('phase8.eway.valid1')::timestamptz);
select public.apply_synthetic_eway_result(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'generate',current_setting('phase8.eway.gen2')::uuid,true,'TEST-EWB-SYNTH-000001',current_setting('phase8.eway.valid1')::timestamptz);
set local role authenticated;
select set_config('phase8.eway.ext1',gen_random_uuid()::text,true);
select public.request_synthetic_eway_action(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'extend',current_setting('phase8.eway.ext1')::uuid,current_setting('phase8.eway.valid1')::timestamptz+interval '1 day');
reset role;
select public.apply_synthetic_eway_result(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'extend',current_setting('phase8.eway.ext1')::uuid,false);
set local role authenticated;
select set_config('phase8.eway.ext2',gen_random_uuid()::text,true);
select set_config('phase8.eway.valid2',(current_setting('phase8.eway.valid1')::timestamptz+interval '2 days')::text,true);
select public.request_synthetic_eway_action(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'extend',current_setting('phase8.eway.ext2')::uuid,current_setting('phase8.eway.valid2')::timestamptz);
reset role;
select public.apply_synthetic_eway_result(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'extend',current_setting('phase8.eway.ext2')::uuid,true,null,current_setting('phase8.eway.valid2')::timestamptz);
set local role authenticated;
select set_config('phase8.eway.cancel1',gen_random_uuid()::text,true);
select public.request_synthetic_eway_action(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'cancel',current_setting('phase8.eway.cancel1')::uuid);
reset role;
select public.apply_synthetic_eway_result(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'cancel',current_setting('phase8.eway.cancel1')::uuid,false);
set local role authenticated;
select set_config('phase8.eway.cancel2',gen_random_uuid()::text,true);
select public.request_synthetic_eway_action(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'cancel',current_setting('phase8.eway.cancel2')::uuid);
reset role;
select public.apply_synthetic_eway_result(current_setting('phase8.eway.org')::uuid,current_setting('phase8.eway.record')::uuid,'cancel',current_setting('phase8.eway.cancel2')::uuid,true);
do $$
declare r public.eway_bill_records; v_events integer;
begin
 select * into r from public.eway_bill_records where id=current_setting('phase8.eway.record')::uuid;
 select count(*) into v_events from public.eway_bill_events where organization_id=r.organization_id and record_id=r.id;
 if r.status<>'cancelled' or r.synthetic_reference<>'TEST-EWB-SYNTH-000001'
  or r.valid_until is distinct from current_setting('phase8.eway.valid2')::timestamptz or v_events<>13 then
  raise exception 'Synthetic lifecycle or idempotent audit failed'; end if;
 raise notice 'PASS draft, generation failure/retry, extension failure/retry, cancellation failure/retry and audit';
end $$;
rollback;
