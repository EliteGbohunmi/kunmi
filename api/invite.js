import { neon } from '@neondatabase/serverless';
import { randomBytes, createHash } from 'crypto';
import { verifyAdminSession, isSameOriginRequest } from './_admin-auth.js';
import { rateLimitRequest } from './_rate-limit.js';

const sql = neon(process.env.DATABASE_URL);
const INVITED_EMAIL = 'obanoriemmanuel@gmail.com';
const HOURS_VALID = 48;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!await verifyAdminSession(req)) return res.status(401).json({ error: 'Unauthorized' });
  if (!isSameOriginRequest(req)) return res.status(403).json({ error: 'Invalid request origin' });
  if (await rateLimitRequest(req, 'admin-private-invite', 5, 900)) {
    return res.status(429).json({ error: 'Too many invitation requests. Try again later.' });
  }

  try {
    await sql`CREATE TABLE IF NOT EXISTS application_invites (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;

    // Reissuing an invitation invalidates any earlier unused link for this email.
    await sql`DELETE FROM application_invites WHERE email = ${INVITED_EMAIL} AND used_at IS NULL`;

    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await sql`INSERT INTO application_invites (token_hash, email, expires_at)
      VALUES (${tokenHash}, ${INVITED_EMAIL}, NOW() + INTERVAL '48 hours')`;

    const host = req.headers['x-forwarded-host'] || req.headers.host || 'startwithkunmi.vercel.app';
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const origin = String(proto).split(',')[0].trim() + '://' + String(host).split(',')[0].trim();
    return res.status(200).json({
      success: true,
      email: INVITED_EMAIL,
      expiresInHours: HOURS_VALID,
      url: origin + '/?invite=' + token
    });
  } catch (err) {
    console.error('[private-invite] error:', err);
    return res.status(500).json({ error: 'Could not create the invitation.' });
  }
}
