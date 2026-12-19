import { requireMembership } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { setMemberStatus } from '@/app/actions';
import { InviteForm } from '@/components/invite-form';
export default async function Members({searchParams}:{searchParams:Promise<{error?:string;success?:string}>}){
 const {supabase,organizationId,role}=await requireMembership('members.read');const query=await searchParams;
 const [{data:members},{data:invitations}]=await Promise.all([
  supabase.from('organization_members').select('user_id,role,status,profiles(email)').eq('organization_id',organizationId).order('created_at',{ascending:false}),
  supabase.from('organization_invitations').select('id,email,role,status,created_at').eq('organization_id',organizationId).order('created_at',{ascending:false}),
 ]);
 return <><h1 className="text-3xl font-bold">Team</h1><p className="text-slate-500 mt-2">Manage access to this organization.</p>{query.error&&<p role="alert" className="text-red-700 mt-3">Could not change member status.</p>}{query.success&&<p role="status" className="text-green-700 mt-3">Member status saved.</p>}
 <div className="grid lg:grid-cols-3 gap-6 mt-7"><div className="card p-6 lg:col-span-2"><h2 className="font-semibold mb-4">Members</h2>{members?.length?members.map(member=><div key={member.user_id} className="border-t py-3 flex flex-wrap justify-between gap-3 text-sm"><span>{(member.profiles as unknown as {email:string})?.email||member.user_id}</span><div className="flex gap-3 items-center"><span className="text-slate-500">{member.role} · {member.status}</span>{can(role,'members.manage')&&member.role!=='owner'&&<form action={setMemberStatus}><input type="hidden" name="user_id" value={member.user_id}/><input type="hidden" name="status" value={member.status==='active'?'suspended':'active'}/><button className={member.status==='active'?'text-red-700':'text-teal-700'}>{member.status==='active'?'Suspend':'Restore'}</button></form>}</div></div>):<p className="text-slate-500">No members yet.</p>}
 <h2 className="font-semibold mt-8 mb-4">Invitations</h2>{invitations?.length?invitations.map(i=><div key={i.id} className="border-t py-3 flex justify-between text-sm"><span>{i.email}</span><span className="text-slate-500">{i.role} · {i.status}</span></div>):<p className="text-slate-500">No invitations yet.</p>}</div><InviteForm/></div></>;
}
