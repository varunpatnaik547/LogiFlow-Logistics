import { describe, expect, it } from 'vitest'; import { can } from '../src/lib/permissions';
describe('permission matrix', () => { it('restricts finance operations', () => { expect(can('accountant','finance.write')).toBe(true); expect(can('driver','finance.write')).toBe(false); expect(can('customer','dashboard.read')).toBe(false); }); });
