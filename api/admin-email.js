import { neon } from '@neondatabase/serverless';
import nodemailer from 'nodemailer';
const sql=neon(process.env.DATABASE_URL);
function json(d,s=200){return new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json','cache-control':'no-store'}})}
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
export default async function handler(req,res){
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 if(!process.env.ADMIN_PASSWORD||req.headers['x-admin-password']!==process.env.ADMIN_PASSWORD)return res.status(401).json({error:'Unauthorized'});
 const {audience,subject,message}=req.body||{};
 if(!['waitlist','accepted','members'].includes(audience)||!String(subject||'').trim()||!String(message||'').trim())return res.status(400).json({error:'Choose an audience and provide a subject and message.'});
 const user=process.env.GMAIL_USER,pass=process.env.GMAIL_APP_PASSWORD;
 if(!user||!pass)return res.status(500).json({error:'Gmail SMTP is not configured.'});
 try{
  let rows=[];
  if(audience==='waitlist')rows=await sql`SELECT name,email FROM waitlist ORDER BY submitted_at DESC`;
  if(audience==='accepted')rows=await sql`SELECT name,email FROM applications WHERE status='accepted' ORDER BY id`;
  if(audience==='members')rows=await sql`SELECT COALESCE(NULLIF(preferred_name,''),full_name) AS name,email FROM members ORDER BY created_at`;
  let senderName = process.env.SWK_SENDER_NAME || 'Start With Kunmi';
  let signature = '';
  try {
    const saved = await sql`SELECT config_value FROM swk_admin_config WHERE config_key = 'settings' LIMIT 1`;
    if (saved.length) {
      senderName = saved[0].config_value.senderName || senderName;
      signature = saved[0].config_value.emailSignature || '';
    }
  } catch {}
  const transporter = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  let sent=0,failed=0;
  for(let i=0;i<rows.length;i+=5){
   await Promise.all(rows.slice(i,i+5).map(async p=>{
    try{
     const first=String(p.name||'there').trim().split(/\s+/)[0]||'there';
     const body=String(message).replace(/\{name\}/gi,first).replace(/\{email\}/gi,p.email)+(signature?'\n\n'+signature:'');
     const html='<div style="font-family:Arial,sans-serif;line-height:1.7;white-space:pre-wrap">'+esc(body)+'</div>';
     await transporter.sendMail({from:'"'+String(process.env.SWK_SENDER_NAME||'Start With Kunmi').replace(/"/g,'')+'" <'+user+'>',to:p.email,subject:String(subject).slice(0,180),text:body,html});
     sent++;
    }catch(e){failed++;console.error('[campaign]',p.email,e.message)}
   }));
  }
  return res.status(200).json({success:true,total:rows.length,sent,failed});
 }catch(e){console.error('[admin-email]',e);return res.status(500).json({error:'Campaign could not be sent.'})}
}