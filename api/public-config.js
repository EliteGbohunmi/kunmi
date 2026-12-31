import { neon } from '@neondatabase/serverless';
export const config = { runtime: 'edge' };
const sql = neon(process.env.DATABASE_URL);
export default async function handler(req){
 if(req.method!=='GET')return new Response('Method not allowed',{status:405});
 try{
  const rows=await sql`SELECT config_key,config_value FROM swk_admin_config WHERE config_key IN ('settings','reviews')`;
  const out={settings:{applicationMode:'automatic',waitlistEnabled:true},reviews:[]};
  for(const r of rows)out[r.config_key]=r.config_value;
  return new Response(JSON.stringify(out),{headers:{'content-type':'application/json','cache-control':'no-store'}});
 }catch(e){return new Response(JSON.stringify({settings:{applicationMode:'waitlist',waitlistEnabled:true},reviews:[]}),{headers:{'content-type':'application/json'}})}
}