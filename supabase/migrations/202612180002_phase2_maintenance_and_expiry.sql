-- Phase 2 service history and document expiry constraints.
create table public.vehicle_maintenance (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 vehicle_id uuid not null,
 service_type text not null check(length(trim(service_type)) between 2 and 120),
 scheduled_on date not null,
 serviced_on date,
 odometer_km numeric(12,1) check(odometer_km >= 0),
 cost numeric(15,2) not null default 0 check(cost >= 0),
 status text not null default 'scheduled' check(status in ('scheduled','completed','cancelled')),
 notes text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(organization_id,id),
 foreign key (organization_id,vehicle_id) references public.vehicles(organization_id,id) on delete restrict,
 check((status='completed' and serviced_on is not null) or (status<>'completed' and serviced_on is null))
);
create index vehicle_maintenance_vehicle_idx on public.vehicle_maintenance(organization_id,vehicle_id,scheduled_on desc);
create index vehicle_maintenance_due_idx on public.vehicle_maintenance(organization_id,scheduled_on) where status='scheduled';
create trigger vehicle_maintenance_touch before update on public.vehicle_maintenance for each row execute function public.touch_updated_at();
create trigger vehicle_maintenance_immutable before update on public.vehicle_maintenance for each row execute function public.master_immutable();
create trigger vehicle_maintenance_audit after insert or update or delete on public.vehicle_maintenance for each row execute function public.master_audit();
alter table public.vehicle_maintenance enable row level security;
create policy maintenance_select on public.vehicle_maintenance for select to authenticated using(public.has_org_role(organization_id,array['owner','operations_manager','booking_executive','accountant']::public.member_role[]));
create policy maintenance_insert on public.vehicle_maintenance for insert to authenticated with check(public.can_manage_master(organization_id) and created_by=auth.uid());
create policy maintenance_update on public.vehicle_maintenance for update to authenticated using(public.can_manage_master(organization_id)) with check(public.can_manage_master(organization_id));
create policy maintenance_delete on public.vehicle_maintenance for delete to authenticated using(public.can_manage_master(organization_id));
grant select,insert,update,delete on public.vehicle_maintenance to authenticated;
alter table public.master_documents add constraint master_documents_dates_check check(expires_on is null or issued_on is null or expires_on>=issued_on);
create index master_documents_expiry_idx on public.master_documents(organization_id,expires_on) where expires_on is not null;
