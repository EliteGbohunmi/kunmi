import { neon } from '@neondatabase/serverless';
export const config = { runtime: 'edge' };
const sql = neon(process.env.DATABASE_URL);
const DEFAULTS = {
  settings: {
    applicationMode: 'waitlist',
    waitlistEnabled: true,
    senderName: 'Start With Kunmi',
    emailSignature: 'Yours in mastery,\\nKunmiTheGreat!',
    programmeName: 'Start With Kunmi',
    programmeYear: '2027'
  },
  reviews: []
};
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}})}
async function ensure(){await sql`CREATE TABLE IF NOT EXISTS swk_admin_config (config_key TEXT PRIMARY KEY, config_value JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`}
async function read(){const rows=await sql`SELECT config_key,config_value FROM swk_admin_config WHERE config_key IN ('settings','reviews')`;const out=JSON.parse(JSON.stringify(DEFAULTS));for(const r of rows)out[r.config_key]=r.config_value;return out}
export default async function handler(req){
 const pw=req.headers.get('x-admin-password');
 if(!process.env.ADMIN_PASSWORD||pw!==process.env.ADMIN_PASSWORD)return json({error:'Unauthorized'},401);
 try{
  await ensure();
  if(req.method==='GET')return json(await read());
  if(req.method!=='PUT')return json({error:'Method not allowed'},405);
  const body=await req.json();
  if(body.settings){
   const s=body.settings;
   const clean={applicationMode:['applications','waitlist','closed'].includes(s.applicationMode)?s.applicationMode:'waitlist',waitlistEnabled:s.waitlistEnabled===true,senderName:String(s.senderName||'Start With Kunmi').slice(0,100),emailSignature:String(s.emailSignature||'').slice(0,1000),programmeName:String(s.programmeName||'Start With Kunmi').slice(0,100),programmeYear:String(s.programmeYear||'2027').slice(0,20)};
   await sql`INSERT INTO swk_admin_config(config_key,config_value) VALUES('settings',${JSON.stringify(clean)}::jsonb) ON CONFLICT(config_key) DO UPDATE SET config_value=EXCLUDED.config_value,updated_at=NOW()`;
  }
  if(Array.isArray(body.reviews)){
   const reviews=body.reviews.slice(0,100).map((r)=>({n:String(r.n||'').slice(0,120),r:String(r.r||'Member of SWK').slice(0,120),t:String(r.t||'').slice(0,5000),i:String(r.i||'').slice(0,2000)})).filter(r=>r.n&&r.t);
   await sql`INSERT INTO swk_admin_config(config_key,config_value) VALUES('reviews',${JSON.stringify(reviews)}::jsonb) ON CONFLICT(config_key) DO UPDATE SET config_value=EXCLUDED.config_value,updated_at=NOW()`;
  }
  return json(await read());
 }catch(e){console.error('[admin-config]',e);return json({error:'Could not save dashboard configuration'},500)}
}