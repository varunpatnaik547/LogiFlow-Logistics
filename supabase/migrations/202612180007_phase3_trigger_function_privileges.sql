-- Trigger helpers have no direct API callers. Restrict EXECUTE and pin search_path.
alter function public.touch_updated_at() set search_path = pg_catalog, extensions;
revoke all on function public.touch_updated_at(), public.new_user_profile(), public.master_audit(), public.record_booking_event(), public.refresh_booking_from_allocation(), public.refresh_bookings_from_trip_event() from public, anon, authenticated;
