export const permissions = ['organization.read','organization.update','members.read','members.invite','members.manage','branches.manage','masters.read','masters.write','dashboard.read','bookings.read','bookings.write','trips.read','trips.write','finance.read','finance.write','driver.trips.read','customer.shipments.read'] as const;
export type Permission = typeof permissions[number];
export type Role = 'owner'|'operations_manager'|'booking_executive'|'accountant'|'driver'|'customer';
const grants: Record<Role, readonly Permission[]> = {
  owner: permissions,
  operations_manager: ['organization.read','members.read','branches.manage','masters.read','masters.write','dashboard.read','bookings.read','bookings.write','trips.read','trips.write','finance.read'],
  booking_executive: ['organization.read','masters.read','masters.write','dashboard.read','bookings.read','bookings.write','trips.read'],
  accountant: ['organization.read','masters.read','dashboard.read','bookings.read','trips.read','finance.read','finance.write'],
  driver: ['driver.trips.read'], customer: ['customer.shipments.read'],
};
export function can(role: Role, permission: Permission) { return grants[role].includes(permission); }
