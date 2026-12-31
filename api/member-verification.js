import { neon } from '@neondatabase/serverless';
import nodemailer from 'nodemailer';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { rateLimitKey, rateLimitRequest } from './_rate-limit.js';

const sql = neon(process.env.DATABASE_URL);
const FOUNDER = (process.env.FOUNDER_EMAIL || 'oluwabukunmidurosomo@gmail.com').toLowerCase();
const COOKIE = 'swk_member_session';
const SESSION_SECONDS = 30 * 60;

function json(res, status, data) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(data);
}
function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}
function hashCode(value) {
  return createHmac('sha256', process.env.GMAIL_APP_PASSWORD || 'missing-email-secret').update(value).digest('hex');
}
function cookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === COOKIE) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}
async function ensureTables() {
  await sql`CREATE TABLE IF NOT EXISTS member_email_verifications (
    email TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS member_profile_sessions (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
  )`;
}
async function isMember(email) {
  if (email === FOUNDER) return true;
  const rows = await sql`SELECT 1 FROM applications WHERE LOWER(email) = ${email} AND status = 'accepted' LIMIT 1`;
  return rows.length > 0;
}
async function sendCode(email, code) {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error('Email delivery is not configured');
  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user, pass }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 8000
  });
  await transporter.sendMail({
    from: '"Start With Kunmi" <' + user + '>',
    to: email,
    subject: 'Your Start With Kunmi verification code',
    text: 'Your verification code is ' + code + '. It expires in 10 minutes. If you did not request this, you can ignore this email.',
    html: '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1C1038"><p>Your Start With Kunmi verification code is:</p><p style="font-size:30px;font-weight:bold;letter-spacing:8px">' + code + '</p><p>This code expires in 10 minutes. If you did not request it, ignore this email.</p></div>'
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (JSON.stringify(body).length > 2000) return json(res, 413, { error: 'Request is too large.' });
  const action = body.action;
  const email = String(body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json(res, 400, { error: 'Enter a valid email address.' });
  }

  try {
    await ensureTables();

    if (action === 'send') {
      if (await rateLimitRequest(req, 'member-code-send', 3, 3600) || await rateLimitKey('member-code-send-email:' + email, 3, 3600)) return json(res, 429, { error: 'Too many code requests. Try again later.' });
      if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
        console.error('[member-verification] Email delivery is not configured');
        return json(res, 503, { error: 'Email verification is temporarily unavailable. Please try again later.' });
      }
      if (!await isMember(email)) {
        // Do not reveal whether an address belongs to a member.
        return json(res, 200, { success: true, message: 'If this email belongs to an accepted member, a code will arrive shortly.' });
      }
      const recent = await sql`SELECT sent_at FROM member_email_verifications WHERE email = ${email} LIMIT 1`;
      if (recent.length && new Date(recent[0].sent_at).getTime() > Date.now() - 60 * 1000) {
        return json(res, 429, { error: 'Please wait a minute before requesting another code.' });
      }
      const code = String(randomInt(100000, 1000000));
      await sql`INSERT INTO member_email_verifications (email, code_hash, expires_at, attempts, sent_at)
        VALUES (${email}, ${hashCode(code)}, NOW() + INTERVAL '10 minutes', 0, NOW())
        ON CONFLICT (email) DO UPDATE SET code_hash = EXCLUDED.code_hash,
        expires_at = EXCLUDED.expires_at, attempts = 0, sent_at = NOW()`;
      try {
        await sendCode(email, code);
      } catch (err) {
        console.error('[member-verification] Email delivery failed:', err.message);
        return json(res, 200, { success: true, message: 'If this email belongs to an accepted member, a code will arrive shortly.' });
      }
      return json(res, 200, { success: true, message: 'If this email belongs to an accepted member, a code will arrive shortly.' });
    }

    if (action === 'verify') {
      if (await rateLimitRequest(req, 'member-code-verify', 10, 900) || await rateLimitKey('member-code-verify-email:' + email, 10, 900)) return json(res, 429, { error: 'Too many verification attempts. Try again later.' });
      const code = String(body.code || '').trim();
      if (!/^\d{6}$/.test(code)) return json(res, 400, { error: 'Enter the six-digit code.' });
      const rows = await sql`UPDATE member_email_verifications
        SET attempts = attempts + 1
        WHERE email = ${email} AND expires_at > NOW() AND attempts < 5
        RETURNING code_hash`;
      if (!rows.length) return json(res, 400, { error: 'That code has expired or is no longer valid. Request a new one.' });
      const actual = Buffer.from(hashCode(code), 'hex');
      const expected = Buffer.from(rows[0].code_hash, 'hex');
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        return json(res, 400, { error: 'That code is incorrect. Check it and try again.' });
      }
      if (!await isMember(email)) return json(res, 403, { error: 'This email is not eligible for member onboarding.' });
      const token = randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
      await sql`INSERT INTO member_profile_sessions (token_hash, email, expires_at)
        VALUES (${hash(token)}, ${email}, ${expiresAt.toISOString()})`;
      await sql`DELETE FROM member_email_verifications WHERE email = ${email}`;
      res.setHeader('Set-Cookie', COOKIE + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + SESSION_SECONDS);
      return json(res, 200, { success: true, founder: email === FOUNDER });
    }

    return json(res, 400, { error: 'Unknown verification action.' });
  } catch (err) {
    console.error('[member-verification] error:', err);
    return json(res, 500, { error: 'We could not verify your email right now. Please try again.' });
  }
}
