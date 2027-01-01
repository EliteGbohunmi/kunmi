import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);
const FOUNDER = (process.env.FOUNDER_EMAIL || 'oluwabukunmidurosomo@gmail.com').toLowerCase();

const ALLOWED_ORIGIN = /^https:\/\/(?:[a-z0-9-]+\.)?netlify\.app$/i;
const MAIN_ORIGIN = 'https://startwithkunmi.vercel.app';

function setCors(req, res) {
  const origin = req.headers.origin || '';
  const allowed = origin === MAIN_ORIGIN || ALLOWED_ORIGIN.test(origin);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  return allowed;
}

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  const allowedOrigin = setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(allowedOrigin ? 204 : 403).end();
  if (origin && !allowedOrigin) return res.status(403).json({ error: 'Origin not allowed' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Invalid email' });
  if (email === FOUNDER) return res.status(200).json({ member: true, founder: true });
  try {
    const r = await sql`SELECT 1 FROM applications WHERE LOWER(email) = ${email} AND status = 'accepted' LIMIT 1`;
    return res.status(200).json({ member: r.length > 0 });
  } catch (err) {
    console.error('[member-check] error:', err);
    return res.status(500).json({ error: 'Something went wrong' });
  }
}
