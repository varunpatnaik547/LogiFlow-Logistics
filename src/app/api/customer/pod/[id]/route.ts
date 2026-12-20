import { z } from 'zod';
import { requireMembership } from '@/lib/auth';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, organizationId } = await requireMembership('customer.shipments.read');
  const parsed = z.uuid().safeParse((await params).id);
  if (!parsed.success) return new Response('Not found', { status: 404 });
  const { data: path, error } = await supabase.rpc('customer_verified_pod_path', { p_org: organizationId, p_pod: parsed.data });
  if (error || !path) return new Response('Not found', { status: 404 });
  const download = await supabase.storage.from('driver-evidence').download(path);
  if (download.error || !download.data) return new Response('Not found', { status: 404 });
  const type = download.data.type;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) return new Response('Not found', { status: 404 });
  return new Response(download.data, { headers: { 'Content-Type': type, 'Content-Disposition': 'attachment; filename="proof-of-delivery"', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
