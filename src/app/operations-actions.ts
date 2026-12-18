'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMembership } from '@/lib/auth';
const id=z.uuid();
const amount=z.string().regex(/^\d+(?:\.\d{1,3})?$/);
const booking=z.object({customer_id:id,branch_id:z.union([z.literal(''),id]),consignor:z.string().trim().min(2).max(160),consignee:z.string().trim().min(2).max(160),pickup_address:z.string().trim().min(3).max(500),delivery_address:z.string().trim().min(3).max(500),booking_date:z.iso.date(),expected_pickup:z.union([z.literal(''),z.iso.date()]),expected_delivery:z.union([z.literal(''),z.iso.date()]),material_description:z.string().trim().min(2).max(500),quantity:amount,quantity_unit:z.enum(['package','kg','tonne']),weight_kg:amount,required_vehicle_type:z.string().trim().max(80),freight_method:z.enum(['per_tonne','per_kg','per_km','per_vehicle','fixed','per_package']),freight_rate:amount,estimated_distance_km:z.union([z.literal(''),amount]),additional_charges:amount,payment_terms:z.string().trim().max(160),special_instructions:z.string().trim().max(1000),eway_bill_reference:z.string().trim().max(100)});
export async function createBooking(form:FormData){
 const {supabase,organizationId}=await requireMembership('bookings.write');
 const parsed=booking.safeParse(Object.fromEntries(form));
 if(!parsed.success)redirect('/bookings?error=validation');
 const {customer_id,...data}=parsed.data;
 const {data:bookingId,error}=await supabase.rpc('create_booking',{p_org:organizationId,p_customer:customer_id,p_data:data});
 if(error||!bookingId)redirect('/bookings?error=create');
 revalidatePath('/bookings');redirect(`/bookings?created=${bookingId}`);
}
export async function confirmBooking(form:FormData){
 const {supabase,organizationId}=await requireMembership('bookings.write');
 const bookingId=id.parse(form.get('id'));
 const {error}=await supabase.rpc('confirm_booking',{p_org:organizationId,p_booking:bookingId});
 if(error)redirect('/bookings?error=confirm');revalidatePath('/bookings');redirect('/bookings');
}
const trip=z.object({branch_id:z.union([z.literal(''),id]),origin:z.string().trim().min(2).max(160),destination:z.string().trim().min(2).max(160),planned_departure:z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),planned_arrival:z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),estimated_distance_km:z.union([z.literal(''),amount])});
export async function createTrip(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');
 const parsed=trip.safeParse(Object.fromEntries(form));if(!parsed.success)redirect('/trips?error=validation');
 const departure=new Date(`${parsed.data.planned_departure}+05:30`),arrival=new Date(`${parsed.data.planned_arrival}+05:30`);
 if(!Number.isFinite(departure.getTime())||!Number.isFinite(arrival.getTime())||arrival<=departure)redirect('/trips?error=dates');
 const {data:tripId,error}=await supabase.rpc('create_trip',{p_org:organizationId,p_data:{...parsed.data,planned_departure:departure.toISOString(),planned_arrival:arrival.toISOString()}});
 if(error||!tripId)redirect('/trips?error=create');revalidatePath('/trips');redirect(`/trips/${tripId}`);
}
export async function scheduleTrip(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const tripId=id.parse(form.get('id'));
 const {error}=await supabase.rpc('transition_trip',{p_org:organizationId,p_trip:tripId,p_next:'scheduled'});
 if(error)redirect(`/trips/${tripId}?error=schedule`);revalidatePath(`/trips/${tripId}`);redirect(`/trips/${tripId}`);
}
export async function assignTrip(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const tripId=id.parse(form.get('id')),vehicleId=id.parse(form.get('vehicle_id')),driverId=id.parse(form.get('driver_id'));
 const {error}=await supabase.rpc('assign_trip',{p_org:organizationId,p_trip:tripId,p_vehicle:vehicleId,p_driver:driverId});
 if(error)redirect(`/trips/${tripId}?error=assign`);revalidatePath(`/trips/${tripId}`);redirect(`/trips/${tripId}`);
}
export async function allocateBooking(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const tripId=id.parse(form.get('id')),bookingId=id.parse(form.get('booking_id'));const quantity=amount.parse(form.get('quantity'));
 const {error}=await supabase.rpc('allocate_booking',{p_org:organizationId,p_trip:tripId,p_booking:bookingId,p_quantity:quantity});
 if(error)redirect(`/trips/${tripId}?error=allocate`);revalidatePath(`/trips/${tripId}`);redirect(`/trips/${tripId}`);
}
export async function removeAllocation(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const tripId=id.parse(form.get('trip_id')),allocationId=id.parse(form.get('allocation_id'));
 const {error}=await supabase.rpc('remove_allocation',{p_org:organizationId,p_allocation:allocationId});
 if(error)redirect(`/trips/${tripId}?error=deallocate`);revalidatePath(`/trips/${tripId}`);redirect(`/trips/${tripId}`);
}
const nextStatuses=z.enum(['loading','dispatched','in_transit','arrived','unloading','delivered','pod_verified','settled','closed','cancelled']);
export async function transitionTrip(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const tripId=id.parse(form.get('id')),next=nextStatuses.parse(form.get('next'));
 const notes=z.string().trim().max(500).parse(form.get('notes')??'');
 const {error}=await supabase.rpc('transition_trip',{p_org:organizationId,p_trip:tripId,p_next:next,p_notes:notes||null});
 if(error)redirect(`/trips/${tripId}?error=transition`);revalidatePath(`/trips/${tripId}`);redirect(`/trips/${tripId}`);
}
export async function createLorryReceipt(form:FormData){
 const {supabase,organizationId}=await requireMembership('bookings.write');const tripId=id.parse(form.get('trip_id')),allocationId=id.parse(form.get('allocation_id'));
 const {data:lrId,error}=await supabase.rpc('create_lorry_receipt',{p_org:organizationId,p_trip_booking:allocationId});
 if(error||!lrId)redirect(`/trips/${tripId}?error=lr`);revalidatePath(`/trips/${tripId}`);redirect(`/lorry-receipts/${lrId}`);
}
export async function cancelLorryReceipt(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const lrId=id.parse(form.get('id'));const reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('cancel_lorry_receipt',{p_org:organizationId,p_lr:lrId,p_reason:reason});
 if(error)redirect(`/lorry-receipts/${lrId}?error=cancel`);revalidatePath(`/lorry-receipts/${lrId}`);redirect(`/lorry-receipts/${lrId}`);
}
export async function duplicateBooking(form:FormData){
 const {supabase,organizationId}=await requireMembership('bookings.write');const bookingId=id.parse(form.get('id'));
 const {data:newId,error}=await supabase.rpc('duplicate_booking',{p_org:organizationId,p_booking:bookingId});
 if(error||!newId)redirect(`/bookings/${bookingId}?error=duplicate`);revalidatePath('/bookings');redirect(`/bookings/${newId}`);
}
export async function cancelBooking(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const bookingId=id.parse(form.get('id'));const reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('cancel_booking',{p_org:organizationId,p_booking:bookingId,p_reason:reason});
 if(error)redirect(`/bookings/${bookingId}?error=cancel`);revalidatePath('/bookings');redirect(`/bookings/${bookingId}`);
}
export async function addTripStop(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const tripId=id.parse(form.get('trip_id'));const name=z.string().trim().min(2).max(160).parse(form.get('name'));const raw=form.get('planned_at');const planned=raw?new Date(`${String(raw)}+05:30`).toISOString():null;
 const {error}=await supabase.rpc('add_trip_stop',{p_org:organizationId,p_trip:tripId,p_name:name,p_planned_at:planned});
 if(error)redirect(`/trips/${tripId}?error=stop`);revalidatePath(`/trips/${tripId}`);redirect(`/trips/${tripId}`);
}
export async function removeTripStop(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const tripId=id.parse(form.get('trip_id'));const stopId=id.parse(form.get('stop_id'));
 const {error}=await supabase.rpc('remove_trip_stop',{p_org:organizationId,p_stop:stopId});
 if(error)redirect(`/trips/${tripId}?error=stop`);revalidatePath(`/trips/${tripId}`);redirect(`/trips/${tripId}`);
}
export async function markTripStop(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const tripId=id.parse(form.get('trip_id'));const stopId=id.parse(form.get('stop_id'));const next=z.enum(['arrived','departed']).parse(form.get('next'));
 const {error}=await supabase.rpc('mark_trip_stop',{p_org:organizationId,p_stop:stopId,p_next:next});
 if(error)redirect(`/trips/${tripId}?error=stop`);revalidatePath(`/trips/${tripId}`);redirect(`/trips/${tripId}`);
}
export async function amendLorryReceipt(form:FormData){
 const {supabase,organizationId}=await requireMembership('trips.write');const lrId=id.parse(form.get('id'));
 const data=z.object({consignor:z.string().trim().min(2).max(160),consignee:z.string().trim().min(2).max(160),payment_terms:z.string().trim().max(160),eway_bill_reference:z.string().trim().max(100),remarks:z.string().trim().max(1000)}).parse(Object.fromEntries(form));
 const reason=z.string().trim().min(5).max(500).parse(form.get('reason'));
 const {error}=await supabase.rpc('amend_lorry_receipt',{p_org:organizationId,p_lr:lrId,p_data:data,p_reason:reason});
 if(error)redirect(`/lorry-receipts/${lrId}?error=amend`);revalidatePath(`/lorry-receipts/${lrId}`);redirect(`/lorry-receipts/${lrId}`);
}
