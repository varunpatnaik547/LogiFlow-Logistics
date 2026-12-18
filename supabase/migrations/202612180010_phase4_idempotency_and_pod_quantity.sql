-- Harden retry semantics and require all allocated cargo to be accounted for on POD.
create or replace function public.record_driver_location(p_org uuid,p_trip uuid,p_lat numeric,p_lng numeric,p_accuracy numeric,p_source text,p_key uuid,p_speed numeric default null,p_heading numeric default null) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_existing public.vehicle_locations; v_id uuid; begin
 if p_key is null or not public.is_assigned_driver(p_org,p_trip) then raise exception 'Forbidden'; end if;
 select * into v_existing from public.vehicle_locations where organization_id=p_org and idempotency_key=p_key;
 if found then if v_existing.trip_id<>p_trip or v_existing.driver_user_id<>auth.uid() or v_existing.latitude is distinct from p_lat or v_existing.longitude is distinct from p_lng or v_existing.source is distinct from p_source then raise exception 'Idempotency key conflict'; end if; return v_existing.id; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.status not in ('dispatched','in_transit','arrived','unloading') or v_trip.vehicle_id is null then raise exception 'Active assigned trip required'; end if;
 if p_lat not between -90 and 90 or p_lng not between -180 and 180 or (p_accuracy is not null and p_accuracy not between 0 and 100000) or (p_speed is not null and p_speed not between 0 and 400) or (p_heading is not null and p_heading not between 0 and 360) or p_source not in ('manual','browser_permission') then raise exception 'Invalid location'; end if;
 insert into public.vehicle_locations(organization_id,trip_id,vehicle_id,driver_user_id,latitude,longitude,accuracy_m,speed_kmh,heading_deg,source,idempotency_key)
 values(p_org,p_trip,v_trip.vehicle_id,auth.uid(),p_lat,p_lng,p_accuracy,p_speed,p_heading,p_source,p_key)
 on conflict(organization_id,idempotency_key) do nothing returning id into v_id;
 if v_id is null then select * into v_existing from public.vehicle_locations where organization_id=p_org and idempotency_key=p_key; if v_existing.trip_id<>p_trip or v_existing.driver_user_id<>auth.uid() or v_existing.latitude is distinct from p_lat or v_existing.longitude is distinct from p_lng or v_existing.source is distinct from p_source then raise exception 'Idempotency key conflict'; end if; return v_existing.id; end if;
 return v_id; end $$;
create or replace function public.submit_driver_expense(p_org uuid,p_trip uuid,p_expense uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_existing public.trip_expenses; v_amount numeric; v_date date; v_category text:=p_data->>'category'; v_method text:=p_data->>'payment_method'; v_path text:=nullif(p_data->>'receipt_path',''); begin
 if p_expense is null or not public.is_assigned_driver(p_org,p_trip) then raise exception 'Forbidden'; end if;
 select * into v_existing from public.trip_expenses where id=p_expense;
 if found then if v_existing.organization_id<>p_org or v_existing.trip_id<>p_trip or v_existing.submitted_by<>auth.uid() or v_existing.category is distinct from p_data->>'category' or v_existing.amount is distinct from (p_data->>'amount')::numeric or v_existing.receipt_path is distinct from nullif(p_data->>'receipt_path','') then raise exception 'Expense ID conflict'; end if; return p_expense; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.status not in ('dispatched','in_transit','arrived','unloading','delivered') then raise exception 'Active or recently delivered trip required'; end if;
 v_amount:=(p_data->>'amount')::numeric; v_date:=(p_data->>'expense_date')::date;
 if v_amount is null or v_amount<=0 or v_amount>1000000 or scale(v_amount)>2 or v_date is null or v_date>current_date+1 or v_date<current_date-90 or v_category not in ('diesel','toll','driver_allowance','food','parking','loading','unloading','repairs','highway_charges','detention','other') or v_method not in ('cash','upi','card','bank_transfer','company_account') or length(coalesce(p_data->>'notes',''))>1000 then raise exception 'Invalid expense'; end if;
 if v_path is not null and (v_path not like p_org::text||'/'||p_trip::text||'/'||p_expense::text||'/%' or not exists(select 1 from storage.objects where bucket_id='driver-evidence' and name=v_path)) then raise exception 'Receipt upload missing'; end if;
 insert into public.trip_expenses(id,organization_id,trip_id,driver_id,submitted_by,category,amount,expense_date,payment_method,receipt_path,notes)
 values(p_expense,p_org,p_trip,v_trip.driver_id,auth.uid(),v_category,v_amount,v_date,v_method,v_path,nullif(trim(p_data->>'notes'),''));
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'expense.submitted','trip_expense',p_expense); return p_expense; end $$;
create or replace function public.submit_driver_pod(p_org uuid,p_trip uuid,p_pod uuid,p_allocation uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_trip public.trips; v_allocation public.trip_bookings; v_existing public.proof_of_delivery; v_delivered numeric; v_damaged numeric; v_missing numeric; v_path text:=p_data->>'image_path'; v_mime text:=p_data->>'mime_type'; v_size integer; begin
 if p_pod is null or not public.is_assigned_driver(p_org,p_trip) then raise exception 'Forbidden'; end if;
 select * into v_existing from public.proof_of_delivery where id=p_pod;
 if found then if v_existing.organization_id<>p_org or v_existing.trip_id<>p_trip or v_existing.submitted_by<>auth.uid() or v_existing.trip_booking_id<>p_allocation or v_existing.image_path is distinct from v_path then raise exception 'POD ID conflict'; end if; return p_pod; end if;
 select * into v_trip from public.trips where organization_id=p_org and id=p_trip for update;
 if not found or v_trip.status not in ('unloading','delivered') then raise exception 'Delivery stage required'; end if;
 select * into v_allocation from public.trip_bookings where organization_id=p_org and trip_id=p_trip and id=p_allocation and status='active';
 if not found then raise exception 'Allocation unavailable'; end if;
 v_delivered:=(p_data->>'delivered_quantity')::numeric;v_damaged:=coalesce((p_data->>'damaged_quantity')::numeric,0);v_missing:=coalesce((p_data->>'missing_quantity')::numeric,0);v_size:=(p_data->>'size_bytes')::integer;
 if length(trim(coalesce(p_data->>'receiver_name',''))) not between 2 and 160 or (p_data->>'receiver_acknowledged')::boolean is distinct from true or (p_data->>'delivery_date')::date is null or (p_data->>'delivery_date')::date>current_date+1 or v_delivered is null or v_delivered<0 or v_damaged<0 or v_missing<0 or v_delivered+v_damaged+v_missing<>v_allocation.quantity or v_delivered+v_damaged+v_missing=0 or length(coalesce(p_data->>'notes',''))>1000 or v_mime not in ('image/jpeg','image/png','image/webp') or v_size not between 1 and 10485760 then raise exception 'Invalid POD'; end if;
 if v_path not like p_org::text||'/'||p_trip::text||'/'||p_pod::text||'/%' or not exists(select 1 from storage.objects where bucket_id='driver-evidence' and name=v_path) then raise exception 'POD image missing'; end if;
 insert into public.proof_of_delivery(id,organization_id,trip_id,trip_booking_id,submitted_by,receiver_name,receiver_acknowledged,delivery_date,delivered_quantity,damaged_quantity,missing_quantity,notes,image_path,mime_type,size_bytes)
 values(p_pod,p_org,p_trip,p_allocation,auth.uid(),trim(p_data->>'receiver_name'),true,(p_data->>'delivery_date')::date,v_delivered,v_damaged,v_missing,nullif(trim(p_data->>'notes'),''),v_path,v_mime,v_size);
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'pod.submitted','proof_of_delivery',p_pod); return p_pod; end $$;
create or replace function public.report_driver_issue(p_org uuid,p_trip uuid,p_issue uuid,p_description text) returns uuid language plpgsql security definer set search_path=pg_catalog,extensions as $$
 declare v_existing public.driver_issues; begin
 if p_issue is null or not public.is_assigned_driver(p_org,p_trip) then raise exception 'Forbidden'; end if;
 select * into v_existing from public.driver_issues where id=p_issue;
 if found then if v_existing.organization_id<>p_org or v_existing.trip_id<>p_trip or v_existing.reported_by<>auth.uid() or v_existing.description is distinct from trim(p_description) then raise exception 'Issue ID conflict'; end if; return p_issue; end if;
 if length(trim(coalesce(p_description,''))) not between 5 and 1000 or not exists(select 1 from public.trips where organization_id=p_org and id=p_trip and status in ('vehicle_assigned','loading','dispatched','in_transit','arrived','unloading')) then raise exception 'Invalid issue'; end if;
 insert into public.driver_issues(id,organization_id,trip_id,reported_by,description) values(p_issue,p_org,p_trip,auth.uid(),trim(p_description));
 insert into public.trip_events(organization_id,trip_id,from_status,to_status,notes,actor_id) select p_org,p_trip,status,status,'Issue reported: '||left(trim(p_description),400),auth.uid() from public.trips where id=p_trip;
 insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id) values(p_org,auth.uid(),'trip.issue_reported','driver_issue',p_issue); return p_issue; end $$;
