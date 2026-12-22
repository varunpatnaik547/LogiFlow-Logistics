import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { markNotificationRead, setTripNotificationPreference } from './actions';

const pageSize = 25;

export default async function Notifications({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { supabase, user } = await requireUser();
  const { data: profile } = await supabase.from('profiles').select('active_organization_id').eq('id', user.id).single();
  const organizationId = profile?.active_organization_id;
  if (!organizationId) return <p>Select an organization to view notifications.</p>;
  const { data: membership } = await supabase.from('organization_members').select('status').eq('organization_id', organizationId).eq('user_id', user.id).single();
  if (membership?.status !== 'active') return <p>This organization is unavailable.</p>;
  const requestedPage = Number((await searchParams).page);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [{ data: items, count, error }, { data: preference }] = await Promise.all([
    supabase.from('notifications').select('id,title,body,target_path,created_at,read_at', { count: 'exact' })
      .eq('organization_id', organizationId).eq('user_id', user.id)
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1),
    supabase.from('notification_preferences').select('enabled').eq('organization_id', organizationId)
      .eq('user_id', user.id).eq('kind', 'trip_status').maybeSingle(),
  ]);
  if (error) return <p role="alert">Could not load notifications.</p>;
  const pages = Math.max(1, Math.ceil((count ?? 0) / pageSize));
  return <div className="space-y-6"><div><h1 className="text-3xl font-bold">Notifications</h1><p className="text-slate-500 mt-2">Trip updates for this organization.</p></div>
    <div className="card p-6"><h2 className="font-semibold">Preferences</h2><p className="text-sm text-slate-500 mt-1">Receive in-app trip status updates.</p>
      <form action={setTripNotificationPreference} className="mt-4 flex items-center gap-3"><select name="enabled" aria-label="Trip status notifications" defaultValue={preference?.enabled === false ? 'false' : 'true'}><option value="true">On</option><option value="false">Off</option></select><button className="btn-primary" type="submit">Save</button></form></div>
    <div className="card p-6"><h2 className="font-semibold mb-3">Inbox</h2>{items?.length ? items.map(item => <div key={item.id} className="border-t py-4 flex flex-wrap justify-between gap-4"><div><p className={item.read_at ? 'font-medium text-slate-600' : 'font-semibold'}>{item.title}</p><p className="text-sm text-slate-600">{item.body}</p><p className="text-xs text-slate-500 mt-1">{new Date(item.created_at).toLocaleString()}</p><Link className="text-sm text-teal-700" href={item.target_path}>View trip</Link></div>{!item.read_at && <form action={markNotificationRead}><input type="hidden" name="id" value={item.id}/><button className="text-sm text-teal-700" type="submit">Mark read</button></form>}</div>) : <p className="text-slate-500">No notifications yet.</p>}</div>
    <nav aria-label="Notification pages" className="flex gap-4 text-sm">{page > 1 && <Link href={`/notifications?page=${page - 1}`}>Previous</Link>}<span>Page {page} of {pages}</span>{page < pages && <Link href={`/notifications?page=${page + 1}`}>Next</Link>}</nav>
  </div>;
}
