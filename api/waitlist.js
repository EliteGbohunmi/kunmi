import { neon } from '@neondatabase/serverless';
import { Redis } from '@upstash/redis';

export const config = { runtime: 'edge' };

const sql = neon(process.env.DATABASE_URL);
const redis = (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN)
  ? new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    })
  : null;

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

async function rateLimited(key, max, seconds) {
  if (!redis) return false;
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, seconds);
    return count > max;
  } catch {
    return false;
  }
}

export default async function handler(req) {
  if (req.method === 'GET') {
    const ip = req.headers.get('x-forwarded-for') || 'unknown';
    if (await rateLimited('ratelimit:waitlist-admin:' + ip, 20, 300)) {
      return json({ error: 'Too many attempts. Try again later.' }, 429);
    }

    const password = req.headers.get('x-admin-password');
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected) return json({ error: 'Server not configured' }, 500);
    if (!password || password !== expected) return json({ error: 'Wrong password' }, 401);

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

  const ip = req.headers.get('x-forwarded-for') || 'unknown';
  if (await rateLimited('ratelimit:waitlist-submit:' + ip, 5, 60)) {
    return json({ error: 'Too many submissions. Please try again in a minute.' }, 429);
  }

  const body = await readBody(req);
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

  try {
    try { const cfg = await sql`SELECT config_value FROM swk_admin_config WHERE config_key = 'settings' LIMIT 1`; if (cfg.length && (cfg[0].config_value.waitlistEnabled === false || ['closed','applications'].includes(cfg[0].config_value.applicationMode))) return json({ error: 'The waitlist is not accepting registrations right now.' }, 403); } catch (e) {}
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
    if (existing.length) return json({ success: true, duplicate: true });

    await sql`
      INSERT INTO waitlist (name, email, whatsapp, country, interest)
      VALUES (${name}, ${email}, ${whatsapp}, ${country}, ${interest})
    `;
    return json({ success: true, duplicate: false });
  } catch (err) {
    console.error('[waitlist] submission DB error:', err);
    return json({ error: 'We could not save your details. Please try again.' }, 500);
  }
}
