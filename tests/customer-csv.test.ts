import { describe,expect,it } from 'vitest';
import { csvCell, customerCsvColumns, parseCsv } from '../src/lib/customer-csv';
describe('customer CSV',()=>{
 it('parses escaped fields and preserves commas',()=>{
  const row=customerCsvColumns.map(k=>k==='company_name'?'"Acme, Logistics"':k==='phone'?'9876543210':'').join(',');
  expect(parseCsv(`${customerCsvColumns.join(',')}\n${row}\n`)[0].company_name).toBe('Acme, Logistics');
 });
 it('rejects extra columns and more than 100 rows',()=>{
  expect(()=>parseCsv(`${customerCsvColumns.join(',')}\nAcme,1\n`)).toThrow();
  const row=customerCsvColumns.map(()=>'').join(',');
  expect(()=>parseCsv(`${customerCsvColumns.join(',')}\n${Array(101).fill(row).join('\n')}`)).toThrow();
 });
 it('quotes formula-like exports to prevent spreadsheet execution',()=>{
  expect(csvCell('=1+1')).toBe('"\'=1+1"');
  expect(csvCell('  =1+1')).toBe('"\'  =1+1"');
  expect(csvCell('Acme "Logistics"')).toBe('"Acme ""Logistics"""');
 });
});
