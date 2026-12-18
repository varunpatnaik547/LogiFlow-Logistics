export const customerCsvColumns=['company_name','contact_person','phone','alternate_phone','email','gstin','billing_address','city','state','pin_code','payment_terms_days','credit_limit','status','notes'] as const;
export type CustomerCsvRow=Record<typeof customerCsvColumns[number],string>;
export function parseCsv(text:string):CustomerCsvRow[]{
 if(text.length>100000) throw new Error('CSV exceeds 100 KB');
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"')quoted=true;else if(c===','){row.push(cell);cell='';}else if(c==='\n'){row.push(cell.replace(/\r$/,''));rows.push(row);row=[];cell='';}else cell+=c;}
 if(quoted) throw new Error('Unclosed CSV quote');
 if(cell||row.length){row.push(cell.replace(/\r$/,''));rows.push(row);}
 const header=rows.shift()?.map(x=>x.replace(/^\uFEFF/,'').trim());
 if(!header || header.some((x,i)=>x!==customerCsvColumns[i]) || header.length!==customerCsvColumns.length) throw new Error('CSV header does not match the customer template');
 if(rows.length<1||rows.length>100) throw new Error('CSV must contain 1 to 100 customers');
 return rows.map((columns,index)=>{if(columns.length!==header.length) throw new Error(`Row ${index+2} has the wrong number of columns`);return Object.fromEntries(header.map((key,i)=>[key,columns[i].trim()])) as CustomerCsvRow;});
}
export function csvCell(value:unknown){const raw=String(value??'');const safe=/^[\s\uFEFF]*[=+@\-]/.test(raw)?`'${raw}`:raw;return `"${safe.replaceAll('"','""')}"`;}
