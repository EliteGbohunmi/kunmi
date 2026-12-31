import { neon } from '@neondatabase/serverless';
import { rateLimitRequest } from './_rate-limit.js';
import { verifyAdminSession } from './_admin-auth.js';

export const config = { runtime: 'edge' };

const sql = neon(process.env.DATABASE_URL);
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

export default async function handler(req) {
  if (req.method === 'GET') {
    if (!await verifyAdminSession(req)) return json({ error: 'Unauthorized' }, 401);
    if (await rateLimitRequest(req, 'admin-waitlist', 30, 60)) return json({ error: 'Too many requests. Please slow down.' }, 429);

    try {
      await sql`
        CREATE TABLE IF NOT EXISTS waitlist (
          id BIGSERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          whatsapp TEXT NOT NULL,
          country TEXT NOT NULL,
          interest TEXT,
          submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      const rows = await sql`
        SELECT id, name, email, whatsapp, country, interest, submitted_at
        FROM waitlist
        ORDER BY submitted_at DESC, id DESC
      `;
      return json({ waitlist: rows, count: rows.length });
    } catch (err) {
      console.error('[waitlist] admin DB error:', err);
      return json({ error: 'Could not load the waitlist' }, 500);
    }
  }

  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const body = await readBody(req);
  if (body && JSON.stringify(body).length > 10000) return json({ error: 'Request is too large.' }, 413);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid request body' }, 400);
  if (body.website && String(body.website).trim()) return json({ success: true });

  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim();
  const whatsapp = String(body.whatsapp || '').trim();
  const country = String(body.country || '').trim();
  const interest = String(body.interest || '').trim().slice(0, 1000) || null;

  if (!name || !email || !whatsapp || !country) {
    return json({ error: 'Please complete all required fields.' }, 400);
  }
  if (name.length > 120 || email.length > 254 || whatsapp.length > 40 || country.length > 100) {
    return json({ error: 'One or more fields are too long.' }, 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Please enter a valid email address.' }, 400);
  }
  if (await rateLimitRequest(req, 'waitlist-submit', 5, 60, email.toLowerCase())) {
    return json({ error: 'Too many submissions from this email. Please try again in a minute.' }, 429);
  }

  try {
    await sql`
      CREATE TABLE IF NOT EXISTS waitlist (
        id BIGSERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        whatsapp TEXT NOT NULL,
        country TEXT NOT NULL,
        interest TEXT,
        submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    const existing = await sql`
      SELECT id FROM waitlist WHERE LOWER(email) = LOWER(${email}) LIMIT 1
    `;
    if (existing.length) return json({ success: true });

    await sql`
      INSERT INTO waitlist (name, email, whatsapp, country, interest)
      VALUES (${name}, ${email}, ${whatsapp}, ${country}, ${interest})
    `;
    return json({ success: true });
  } catch (err) {
    console.error('[waitlist] submission DB error:', err);
    return json({ error: 'We could not save your details. Please try again.' }, 500);
  }
}
