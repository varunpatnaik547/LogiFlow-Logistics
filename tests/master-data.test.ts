import { describe, expect, it } from 'vitest';
import { parseMasterInput } from '../src/lib/master-data';
function form(values: Record<string,string>) { const data = new FormData(); for (const [key,value] of Object.entries(values)) data.set(key,value); return data; }
describe('master input validation', () => {
 it('defaults customer amounts to zero and rejects negative limits', () => {
  const input = parseMasterInput('customers',form({company_name:'Sample Customer',phone:'9876543210'}));
  expect(input.credit_limit).toBe(0);
  expect(input.payment_terms_days).toBe(0);
  expect(() => parseMasterInput('customers',form({company_name:'Sample Customer',phone:'9876543210',credit_limit:'-1'}))).toThrow();
 });
 it('requires a valid vendor identifier for hired vehicles', () => {
  expect(() => parseMasterInput('vehicles',form({registration_number:'CG04AB1234',vehicle_type:'Truck',ownership_type:'hired'}))).toThrow();
  const input = parseMasterInput('vehicles',form({registration_number:'CG04AB1234',vehicle_type:'Truck',ownership_type:'owned',vendor_id:crypto.randomUUID()}));
  expect(input.vendor_id).toBeNull();
 });
});
