import { z } from 'zod';

export const masterKinds = ['customers','transport_vendors','drivers','vehicles','branches'] as const;
export type MasterKind = typeof masterKinds[number];
export const masterFields: Record<MasterKind, readonly { name: string; label: string; required?: boolean; type?: string; options?: readonly string[] }[]> = {
  customers: [
    { name: 'company_name', label: 'Company name', required: true }, { name: 'contact_person', label: 'Contact person' }, { name: 'phone', label: 'Phone', required: true }, { name: 'alternate_phone', label: 'Alternate phone' }, { name: 'email', label: 'Email', type: 'email' }, { name: 'gstin', label: 'GSTIN' }, { name: 'billing_address', label: 'Billing address' }, { name: 'city', label: 'City' }, { name: 'state', label: 'State' }, { name: 'pin_code', label: 'PIN code' }, { name: 'payment_terms_days', label: 'Payment terms (days)', type: 'number' }, { name: 'credit_limit', label: 'Credit limit (INR)', type: 'number' }, { name: 'status', label: 'Status', options: ['active','inactive'] }, { name: 'notes', label: 'Notes' },
  ],
  transport_vendors: [
    { name: 'name', label: 'Vendor name', required: true }, { name: 'contact_person', label: 'Contact person' }, { name: 'phone', label: 'Phone', required: true }, { name: 'email', label: 'Email', type: 'email' }, { name: 'gstin', label: 'GSTIN' }, { name: 'address', label: 'Address' }, { name: 'payment_terms_days', label: 'Payment terms (days)', type: 'number' }, { name: 'status', label: 'Status', options: ['active','inactive'] },
  ],
  drivers: [
    { name: 'full_name', label: 'Full name', required: true }, { name: 'phone', label: 'Phone', required: true }, { name: 'email', label: 'Email', type: 'email' }, { name: 'address', label: 'Address' }, { name: 'employee_id', label: 'Employee ID' }, { name: 'licence_number', label: 'Licence number', required: true }, { name: 'licence_expiry', label: 'Licence expiry', type: 'date' }, { name: 'joined_on', label: 'Joined on', type: 'date' }, { name: 'employment_type', label: 'Employment', options: ['employee','contract'] }, { name: 'emergency_contact', label: 'Emergency contact' }, { name: 'status', label: 'Status', options: ['available','assigned','on_trip','on_leave','inactive'] },
  ],
  vehicles: [
    { name: 'registration_number', label: 'Registration number', required: true }, { name: 'vehicle_type', label: 'Vehicle type', required: true }, { name: 'manufacturer', label: 'Manufacturer' }, { name: 'model', label: 'Model' }, { name: 'manufacturing_year', label: 'Manufacturing year', type: 'number' }, { name: 'payload_capacity', label: 'Payload capacity', type: 'number' }, { name: 'capacity_unit', label: 'Capacity unit', options: ['tonne','kg'] }, { name: 'ownership_type', label: 'Ownership', options: ['owned','hired'] }, { name: 'vendor_id', label: 'Vendor ID (required for hired)' }, { name: 'odometer_km', label: 'Odometer (km)', type: 'number' }, { name: 'fuel_type', label: 'Fuel type' }, { name: 'mileage_kmpl', label: 'Mileage (km/l)', type: 'number' }, { name: 'status', label: 'Status', options: ['available','reserved','on_trip','maintenance','out_of_service','inactive'] }, { name: 'driver_id', label: 'Driver ID' }, { name: 'gps_reference', label: 'GPS reference' },
  ],
  branches: [
    { name: 'name', label: 'Branch name', required: true }, { name: 'city', label: 'City' }, { name: 'state', label: 'State' },
  ],
};
export const masterTitles: Record<MasterKind,string> = { customers: 'Customers', transport_vendors: 'Transport vendors', drivers: 'Drivers', vehicles: 'Vehicles', branches: 'Branches' };
export const masterKey: Record<MasterKind,string> = { customers: 'company_name', transport_vendors: 'name', drivers: 'full_name', vehicles: 'registration_number', branches: 'name' };
export function parseMasterKind(value: string): MasterKind { return z.enum(masterKinds).parse(value); }
export function parseMasterInput(kind: MasterKind, form: FormData) {
  const result: Record<string, string | number | null> = {};
  for (const field of masterFields[kind]) {
    const raw = String(form.get(field.name) ?? '').trim();
    if (field.required && (raw.length < 2 || raw.length > 160)) throw new Error(`Invalid ${field.label}`);
    if (field.options && raw && !field.options.includes(raw)) throw new Error(`Invalid ${field.label}`);
    if (field.type === 'email' && raw && !z.email().safeParse(raw).success) throw new Error(`Invalid ${field.label}`);
    if (field.name.endsWith('_id') && raw && !z.uuid().safeParse(raw).success) throw new Error(`Invalid ${field.label}`);
    if ((field.name === 'phone' || field.name === 'alternate_phone' || field.name === 'emergency_contact') && raw && !/^[+0-9 ()-]{8,20}$/.test(raw)) throw new Error(`Invalid ${field.label}`);
    if (field.name === 'pin_code' && raw && !/^\d{6}$/.test(raw)) throw new Error('Invalid PIN code');
    if (field.name === 'gstin' && raw && !/^[0-9A-Z]{15}$/.test(raw.toUpperCase())) throw new Error('Invalid GSTIN');
    if (field.type === 'number') {
      if (raw && (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) > 999999999999)) throw new Error(`Invalid ${field.label}`);
      result[field.name] = raw ? Number(raw) : (field.name === 'credit_limit' || field.name === 'payment_terms_days' ? 0 : null);
    } else result[field.name] = raw || null;
  }
  if (kind === 'vehicles' && result.ownership_type === 'hired' && !result.vendor_id) throw new Error('Hired vehicles require a vendor ID');
  if (kind === 'vehicles' && result.ownership_type === 'owned') result.vendor_id = null;
  if (typeof result.payment_terms_days === 'number' && (!Number.isInteger(result.payment_terms_days) || result.payment_terms_days > 365)) throw new Error('Invalid payment terms');
  if (typeof result.manufacturing_year === 'number' && (!Number.isInteger(result.manufacturing_year) || result.manufacturing_year < 1950 || result.manufacturing_year > 2100)) throw new Error('Invalid manufacturing year');
  if (typeof result.credit_limit === 'number' && result.credit_limit > 9999999999999) throw new Error('Invalid credit limit');
  return result;
}
