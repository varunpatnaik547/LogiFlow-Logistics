import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { publicEnv } from '@/lib/env';

const tokenSchema=z.string().regex(/^[0-9a-f]{64}$/);
const snapshotSchema=z.object({status:z.enum(['Processing','Preparing','In transit','Delivered','Cancelled']),expected_delivery:z.string().nullable()});
export async function publicTrackingSnapshot(raw:string){
 const parsed=tokenSchema.safeParse(raw);
 if(!parsed.success)return {kind:'missing' as const};
 const env=publicEnv();
 const client=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.rpc('public_tracking_snapshot',{p_token:parsed.data});
 if(error){if(error.message.includes('Rate limit exceeded'))return {kind:'limited' as const};return {kind:'error' as const};}
 const snapshot=snapshotSchema.safeParse(data);
 return snapshot.success?{kind:'found' as const,data:snapshot.data}:{kind:'missing' as const};
}
