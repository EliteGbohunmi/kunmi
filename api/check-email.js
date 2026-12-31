import { neon } from '@neondatabase/serverless';
import { rateLimitRequest } from './_rate-limit.js';

export const config = { runtime: 'edge' };

const sql = neon(process.env.DATABASE_URL);

export default async function handler(req) {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  if (await rateLimitRequest(req, 'check-email', 10, 60)) return json({ error: 'Too many requests' }, 429);

  let body;
  try { body = await req.json(); } catch { return json({ error: 'Invalid body' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || JSON.stringify(body).length > 2000) return json({ error: 'Invalid body' }, 400);

  const email = String(body.email || '').trim();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return json({ exists: false });
  }

  try {
    const rows = await sql`
      SELECT 1 FROM applications
      WHERE LOWER(email) = LOWER(${email})
      LIMIT 1
    `;
    return json({ exists: rows.length > 0 }, 200);
  } catch (err) {
    console.error('[check-email] DB error:', err);
    // Fail open — return false so we don't block submission if the DB hiccups
    return json({ exists: false }, 200);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  });
}