import { requireMembership } from '@/lib/auth';
import { linkCustomerAccount } from '@/app/customer-portal-actions';

export default async function CustomerLinks({ searchParams }: { searchParams: Promise<{ error?: string; success?: string }> }) {
  const { supabase, organizationId, role } = await requireMembership('members.manage');
  if (role !== 'owner') return <p>Owner access required.</p>;
  const query = await searchParams;
  const [{ data: members }, { data: customers }, { data: links }] = await Promise.all([
    supabase.from('organization_members').select('user_id,profiles(email)').eq('organization_id', organizationId).eq('role', 'customer').eq('status', 'active').limit(500),
    supabase.from('customers').select('id,company_name').eq('organization_id', organizationId).eq('status', 'active').order('company_name').limit(500),
    supabase.from('customer_account_links').select('user_id,customer_id').eq('organization_id', organizationId).limit(500),
  ]);
  const linked = new Map((links ?? []).map(link => [link.user_id, link.customer_id]));
  return <><h1 className="text-3xl font-bold">Customer accounts</h1><p className="text-slate-600 mt-2">Invite a customer member, then link their account to one customer record. The portal opens only for linked accounts.</p>{query.error && <p role="alert" className="text-red-700 mt-3">Link failed. Check the active customer and member.</p>}{query.success && <p role="status" className="text-green-700 mt-3">Customer link saved.</p>}<section className="card p-5 mt-6 space-y-4">{members?.map(member => <form action={linkCustomerAccount} key={member.user_id} className="grid sm:grid-cols-3 gap-3 items-end border-b pb-4"><input type="hidden" name="user_id" value={member.user_id}/><div className="text-sm font-medium">{(member.profiles as unknown as { email?: string })?.email ?? member.user_id}</div><label className="text-sm">Customer record<select name="customer_id" defaultValue={linked.get(member.user_id) ?? ''} required><option value="">Choose customer</option>{customers?.map(customer => <option key={customer.id} value={customer.id}>{customer.company_name}</option>)}</select></label><button className="btn">Save link</button></form>)}{!members?.length && <p className="text-slate-500">No active customer members yet.</p>}</section></>;
}
