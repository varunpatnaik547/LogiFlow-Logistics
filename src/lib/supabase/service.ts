import { createClient } from '@supabase/supabase-js';
import { publicEnv } from '@/lib/env';

export function supabaseService() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw Error('Server billing writer unavailable');
  return createClient(publicEnv().NEXT_PUBLIC_SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
