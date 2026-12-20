import { describe, expect, it } from 'vitest';
import { reportFilters, reportRangeError } from '../src/lib/report-filters';

describe('report filters', () => {
  it('accepts empty optional form fields while preserving the selected report', () => {
    const value=reportFilters.parse({kind:'fleet',from:'',to:'',customer:'',vehicle:'',status:'',page:'2'});
    expect(value).toEqual({kind:'fleet',page:2});
  });
  it('rejects forged identifiers and invalid date spans', () => {
    expect(reportFilters.safeParse({kind:'shipments',customer:'not-an-id'}).success).toBe(false);
    expect(reportRangeError(reportFilters.parse({kind:'fleet',from:'2026-01-01',to:'2027-02-01'}))).toBeTruthy();
    expect(reportRangeError(reportFilters.parse({kind:'trips',from:'2027-02-01',to:'2027-01-01'}))).toBeTruthy();
  });
});
