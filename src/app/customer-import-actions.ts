'use server';
import { revalidatePath } from 'next/cache';
import { requireMembership } from '@/lib/auth';
import { parseCsv } from '@/lib/customer-csv';
import { parseMasterInput } from '@/lib/master-data';
export type ImportState={error:string|null;success:string|null};
export async function importCustomers(_previous:ImportState,form:FormData):Promise<ImportState>{
 const {supabase,organizationId,user}=await requireMembership('masters.write');
 let parsed;try{parsed=parseCsv(String(form.get('csv')??''));}catch(e){return{error:e instanceof Error?e.message:'Invalid CSV',success:null};}
 let records;try{records=parsed.map(row=>{const data=new FormData();for(const [key,value] of Object.entries(row))data.set(key,value);return {...parseMasterInput('customers',data),organization_id:organizationId,created_by:user.id};});}catch(e){return{error:e instanceof Error?e.message:'Invalid customer',success:null};}
 const {error}=await supabase.from('customers').insert(records);
 if(error)return{error:error.code==='23505'?'Duplicate customer name or GSTIN. No rows were imported.':'Import failed. No rows were imported.',success:null};
 revalidatePath('/masters/customers');return{error:null,success:`Imported ${records.length} customers.`};
}
