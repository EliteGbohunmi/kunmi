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
  reviews: [{"n":"Jesutofunmi","r":"Member of SWK","t":"For me, the 12-day challenge was a period of intentional preparation, reflection, and realignment ahead of 2027. I went into it with specific objectives across my spiritual life, academics, finances, physical well-being, and mental development, and I'm grateful that I was able to accomplish everything I set out to do. Beyond the tasks themselves, it gave me an opportunity to evaluate myself honestly, identify areas that needed improvement, establish clearer priorities, and become more intentional about the person I'm becoming. It was a worthwhile experience, and I'm looking forward to building on the foundation I've established!","i":""},{"n":"Isaac","r":"Member of SWK","t":"To be honest, the 12 Days Challenge showed me the importance of a community where people \"do\". It was easier to do stuff, and not just think about it or wish I did. While I did not tick off everything I wanted to do, it made me confident that I could do, with the right system. Thank you, Kunmi for this community.","i":""},{"n":"Anointed","r":"Member of SWK","t":"The 12 Days to Christmas Challenge was an interesting experience for me. One thing I particularly appreciate about the challenge is how it pushed me to do more, especially when it came to creating and putting myself out there. In fact, it was during this challenge that I got the idea to start my 40 Posts in 17 Days Challenge on Instagram. Through conversations from people in the community and when Kunmi talked about Volume and I got the encouragement to give it a shot. Another thing I learnt was the importance of having a good community around you. Sometimes, seeing other people share what they've been working on makes you want to do more yourself. You don't necessarily want to be left behind. And whenever we were asked to share our progress, I always wanted to have something to show. I wanted to be able to say, \"I've done this too.\" That, for me, was accountability. The challenge pushed me to try different things, take action on ideas I might otherwise have postponed, and do things I probably wouldn't have done on my own. Overall, I'm glad I participated. More than anything, it reminded me that the people you surround yourself with can influence how much you do and how far you're willing to push yourself.","i":""},{"n":"SWKite name","r":"Member of SWK","t":"Add what they said about the 12 Days to Christmas Challenge here.","i":""},{"n":"SWKite name","r":"Member of SWK","t":"Add what they said about the 12 Days to Christmas Challenge here.","i":""},{"n":"SWKite name","r":"Member of SWK","t":"Add what they said about the 12 Days to Christmas Challenge here.","i":""},{"n":"SWKite name","r":"Member of SWK","t":"Add what they said about the 12 Days to Christmas Challenge here.","i":""},{"n":"SWKite name","r":"Member of SWK","t":"Add what they said about the 12 Days to Christmas Challenge here.","i":""},{"n":"SWKite name","r":"Member of SWK","t":"Add what they said about the 12 Days to Christmas Challenge here.","i":""},{"n":"SWKite name","r":"Member of SWK","t":"Add what they said about the 12 Days to Christmas Challenge here.","i":""}]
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