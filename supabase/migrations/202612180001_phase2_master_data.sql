-- Phase 2 master data. Apply only after review on the confirmed development project.
create table public.customers (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete restrict,
 company_name text not null check(length(trim(company_name)) between 2 and 160), contact_person text, phone text not null check(length(trim(phone)) between 8 and 20), alternate_phone text, email text, gstin text,
 billing_address text, city text, state text, pin_code text, payment_terms_days integer not null default 0 check(payment_terms_days between 0 and 365), credit_limit numeric(15,2) not null default 0 check(credit_limit >= 0), status text not null default 'active' check(status in ('active','inactive')), notes text,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(organization_id,id)
);
create unique index customers_org_name_idx on public.customers(organization_id,lower(company_name));
create unique index customers_org_gstin_idx on public.customers(organization_id,upper(gstin)) where gstin is not null and gstin <> '';
create table public.customer_addresses (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, customer_id uuid not null, label text not null, address text not null, city text not null, state text not null, pin_code text,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(organization_id,id),
 foreign key (organization_id,customer_id) references public.customers(organization_id,id) on delete restrict
);
create index customer_addresses_customer_idx on public.customer_addresses(organization_id,customer_id);
create table public.transport_vendors (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete restrict,
 name text not null check(length(trim(name)) between 2 and 160), contact_person text, phone text not null, email text, gstin text, address text, payment_terms_days integer not null default 0 check(payment_terms_days between 0 and 365), status text not null default 'active' check(status in ('active','inactive')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(organization_id,id)
);
create unique index vendors_org_name_idx on public.transport_vendors(organization_id,lower(name));
create table public.drivers (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete restrict,
 full_name text not null check(length(trim(full_name)) between 2 and 160), phone text not null, email text, address text, employee_id text, licence_number text not null, licence_expiry date, joined_on date, employment_type text not null default 'employee' check(employment_type in ('employee','contract')), emergency_contact text,
 status text not null default 'available' check(status in ('available','assigned','on_trip','on_leave','inactive')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(organization_id,id)
);
create unique index drivers_org_licence_idx on public.drivers(organization_id,upper(licence_number));
create unique index drivers_org_employee_idx on public.drivers(organization_id,employee_id) where employee_id is not null;
create table public.vehicles (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete restrict,
 registration_number text not null, vehicle_type text not null, manufacturer text, model text, manufacturing_year integer check(manufacturing_year between 1950 and 2100), payload_capacity numeric(12,2) check(payload_capacity > 0), capacity_unit text not null default 'tonne' check(capacity_unit in ('tonne','kg')),
 ownership_type text not null check(ownership_type in ('owned','hired')), vendor_id uuid, odometer_km numeric(12,1) check(odometer_km >= 0), fuel_type text, mileage_kmpl numeric(8,2) check(mileage_kmpl > 0), status text not null default 'available' check(status in ('available','reserved','on_trip','maintenance','out_of_service','inactive')), driver_id uuid, gps_reference text,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(organization_id,id),
 foreign key (organization_id,vendor_id) references public.transport_vendors(organization_id,id) on delete restrict,
 foreign key (organization_id,driver_id) references public.drivers(organization_id,id) on delete restrict,
 check((ownership_type='hired' and vendor_id is not null) or (ownership_type='owned' and vendor_id is null))
);
create unique index vehicles_org_registration_idx on public.vehicles(organization_id,upper(registration_number));
create index vehicles_org_status_idx on public.vehicles(organization_id,status);
create table public.master_documents (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete restrict,
 entity_type text not null check(entity_type in ('customer','driver','vehicle','vendor')), customer_id uuid, driver_id uuid, vehicle_id uuid, vendor_id uuid,
 document_type text not null, storage_path text not null unique, original_name text not null, mime_type text not null, size_bytes integer not null check(size_bytes > 0 and size_bytes <= 10485760), issued_on date, expires_on date,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(organization_id,id),
 foreign key (organization_id,customer_id) references public.customers(organization_id,id) on delete restrict,
 foreign key (organization_id,driver_id) references public.drivers(organization_id,id) on delete restrict,
 foreign key (organization_id,vehicle_id) references public.vehicles(organization_id,id) on delete restrict,
 foreign key (organization_id,vendor_id) references public.transport_vendors(organization_id,id) on delete restrict,
 check((entity_type='customer' and customer_id is not null and driver_id is null and vehicle_id is null and vendor_id is null) or
       (entity_type='driver' and driver_id is not null and customer_id is null and vehicle_id is null and vendor_id is null) or
       (entity_type='vehicle' and vehicle_id is not null and customer_id is null and driver_id is null and vendor_id is null) or
       (entity_type='vendor' and vendor_id is not null and customer_id is null and driver_id is null and vehicle_id is null)),
 check(storage_path = organization_id::text || '/' || id::text || '/' || original_name)
);
create index master_documents_entity_idx on public.master_documents(organization_id,entity_type,created_at desc);
create or replace function public.can_manage_master(p_org uuid) returns boolean language sql stable security definer set search_path = pg_catalog, extensions as $$
 select public.has_org_role(p_org,array['owner','operations_manager','booking_executive']::public.member_role[])
$$;
revoke all on function public.can_manage_master(uuid) from public;
grant execute on function public.can_manage_master(uuid) to authenticated;
create or replace function public.master_audit() returns trigger language plpgsql security definer set search_path = pg_catalog, extensions as $$
 declare v_row record; begin
  if tg_op='DELETE' then v_row := old; else v_row := new; end if;
  insert into public.audit_logs(organization_id,actor_id,action,entity_type,entity_id)
  values(v_row.organization_id,auth.uid(),lower(tg_table_name)||'.'||lower(tg_op),tg_table_name,v_row.id);
  if tg_op='DELETE' then return old; end if; return new;
 end $$;
create or replace function public.master_immutable() returns trigger language plpgsql set search_path = pg_catalog as $$
 begin if new.id is distinct from old.id or new.organization_id is distinct from old.organization_id or new.created_by is distinct from old.created_by then raise exception 'Immutable master identity'; end if; return new; end $$;
do $$ declare t text; begin foreach t in array array['customers','customer_addresses','transport_vendors','drivers','vehicles','master_documents'] loop
 execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',t||'_touch',t);
 execute format('create trigger %I before update on public.%I for each row execute function public.master_immutable()',t||'_immutable',t);
 execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.master_audit()',t||'_audit',t);
 execute format('alter table public.%I enable row level security',t);
 execute format('create policy %I on public.%I for select to authenticated using(public.has_org_role(organization_id,array[''owner'',''operations_manager'',''booking_executive'',''accountant'']::public.member_role[]))',t||'_select',t);
 execute format('create policy %I on public.%I for insert to authenticated with check(public.can_manage_master(organization_id) and created_by=auth.uid())',t||'_insert',t);
 execute format('create policy %I on public.%I for update to authenticated using(public.can_manage_master(organization_id)) with check(public.can_manage_master(organization_id))',t||'_update',t);
 execute format('create policy %I on public.%I for delete to authenticated using(public.can_manage_master(organization_id))',t||'_delete',t);
 execute format('grant select,insert,update,delete on public.%I to authenticated',t);
 end loop; end $$;
-- Branches existed in Phase 1; writes are now available to owners and operations managers.
create policy branches_insert on public.branches for insert to authenticated with check(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]) and created_by=auth.uid());
create policy branches_update on public.branches for update to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[])) with check(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]));
create policy branches_delete on public.branches for delete to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager']::public.member_role[]));
grant insert,update,delete on public.branches to authenticated;
create trigger branches_audit after insert or update or delete on public.branches for each row execute function public.master_audit();
create trigger branches_immutable before update on public.branches for each row execute function public.master_immutable();
-- Private storage. Object paths must begin with the tenant UUID and match a registered document row for reads.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('master-documents','master-documents',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy master_documents_storage_read on storage.objects for select to authenticated using(
 bucket_id='master-documents' and exists(select 1 from public.master_documents d where d.storage_path=name and d.organization_id::text=split_part(name,'/',1) and public.is_member(d.organization_id))
);
create policy master_documents_storage_upload on storage.objects for insert to authenticated with check(
 bucket_id='master-documents' and public.can_manage_master((split_part(name,'/',1))::uuid) and exists(select 1 from public.master_documents d where d.storage_path=name and d.created_by=auth.uid())
);
create policy master_documents_storage_delete on storage.objects for delete to authenticated using(
 bucket_id='master-documents' and exists(select 1 from public.master_documents d where d.storage_path=name and public.can_manage_master(d.organization_id))
);
