import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);
const FOUNDER = (process.env.FOUNDER_EMAIL || 'oluwabukunmidurosomo@gmail.com').toLowerCase();

export default async function handler(req, res) {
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
