import { requireMembership } from '@/lib/auth';
import { csvCell, customerCsvColumns } from '@/lib/customer-csv';
export async function GET(){
 const {supabase,organizationId}=await requireMembership('masters.read');
 const rows=[customerCsvColumns.join(',')];
 for(let offset=0;offset<50000;offset+=1000){
  const {data,error}=await supabase.from('customers').select(customerCsvColumns.join(',')).eq('organization_id',organizationId).order('id',{ascending:true}).range(offset,offset+999);
  if(error)return new Response('Export failed',{status:500});
  rows.push(...(data??[]).map(row=>customerCsvColumns.map(key=>csvCell((row as unknown as Record<string,unknown>)[key])).join(',')));
  if((data??[]).length<1000)break;
  if(offset===49000)return new Response('Export exceeds 50,000 rows; contact support.',{status:413});
 }
 return new Response(rows.join('\r\n')+'\r\n',{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="customers.csv"','Cache-Control':'private, no-store'}});
}
