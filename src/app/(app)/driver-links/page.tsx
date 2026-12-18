import { requireMembership } from '@/lib/auth';
import { linkDriverAccount } from '@/app/driver-actions';
export default async function DriverLinks({searchParams}:{searchParams:Promise<{error?:string;success?:string}>}){
 const {supabase,organizationId}=await requireMembership('trips.write');const query=await searchParams;
 const [{data:drivers},{data:members}]=await Promise.all([
  supabase.from('drivers').select('id,full_name,licence_number,auth_user_id').eq('organization_id',organizationId).order('full_name').limit(1000),
  supabase.from('organization_members').select('user_id,profiles(email)').eq('organization_id',organizationId).eq('role','driver').eq('status','active').limit(1000),
 ]);
 const emails=new Map((members??[]).map(m=>[m.user_id,(m.profiles as unknown as {email:string})?.email??m.user_id]));
 return <><h1 className="text-3xl font-bold">Driver accounts</h1><p className="text-slate-500 mt-2">Link an invited driver member to one driver record before assigning mobile trip access.</p>{query.error&&<p role="alert" className="text-red-700 mt-3">Could not link this account. Check role, active trips and existing links.</p>}{query.success&&<p role="status" className="text-green-700 mt-3">Driver account link saved.</p>}
 <section className="card p-5 mt-6"><h2 className="font-semibold">Driver links</h2>{drivers?.map(driver=><form key={driver.id} action={linkDriverAccount} className="border-t py-4 mt-3 grid sm:grid-cols-3 gap-3 items-end"><input type="hidden" name="driver_id" value={driver.id}/><div><strong>{driver.full_name}</strong><p className="text-sm text-slate-500">{driver.licence_number}</p></div><label className="text-sm">Driver member<select name="user_id" defaultValue={driver.auth_user_id??''}><option value="">Unlinked</option>{members?.map(member=><option key={member.user_id} value={member.user_id}>{emails.get(member.user_id)}</option>)}</select></label><button className="btn">Save link</button></form>)}{!drivers?.length&&<p className="text-sm text-slate-500 mt-3">Create a driver record first.</p>}</section></>;
}
