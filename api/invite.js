import { neon } from '@neondatabase/serverless';
import { randomBytes, createHash } from 'crypto';

const sql = neon(process.env.DATABASE_URL);

function sameOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!origin || !host) return false;
  try { return new URL(origin).host.toLowerCase() === String(host).split(',')[0].trim().toLowerCase(); }
  catch { return false; }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Invalid request origin' });

  const expected = process.env.ADMIN_PASSWORD;
  const supplied = req.headers['x-admin-password'];
  if (!expected || !supplied || supplied !== expected) {
    return res.status(401).json({ error: 'Admin password is incorrect.' });
  }

  const email = String(req.body?.email || '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }

  try {
    await sql`CREATE TABLE IF NOT EXISTS application_invites (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;
    // A new invite invalidates any earlier unused invite for this email.
    await sql`DELETE FROM application_invites WHERE email = ${email} AND used_at IS NULL`;

    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await sql`INSERT INTO application_invites (token_hash, email, expires_at)
      VALUES (${tokenHash}, ${email}, NOW() + INTERVAL '48 hours')`;

    return res.status(200).json({
      success: true,
      email,
      expiresInHours: 48,
      path: '/?invite=' + token
    });
  } catch (err) {
    console.error('[private-invite] error:', err);
    return res.status(500).json({ error: 'Could not create the invitation.' });
  }
}
