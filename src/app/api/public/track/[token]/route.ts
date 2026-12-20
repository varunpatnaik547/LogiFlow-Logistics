import { publicTrackingSnapshot } from '@/lib/public-tracking';

export async function GET(_request:Request,{params}:{params:Promise<{token:string}>}){
 const result=await publicTrackingSnapshot((await params).token);
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
 if(result.kind==='limited')return Response.json({error:'Rate limit exceeded'},{status:429,headers});
 if(result.kind==='error')return Response.json({error:'Tracking unavailable'},{status:503,headers});
 if(result.kind==='missing')return Response.json({error:'Tracking link unavailable'},{status:404,headers});
 return Response.json(result.data,{headers});
}
