export function documentExpiryWindow(){
 const now=new Date();
 return {today:now.toISOString().slice(0,10),soon:new Date(now.getTime()+30*86400000).toISOString().slice(0,10)};
}
