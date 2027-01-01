import { neon } from '@neondatabase/serverless';
import { createHash } from 'crypto';
import { getIntake, isOpen } from './_intake.js';
import { Redis } from '@upstash/redis';
import nodemailer from 'nodemailer';

const sql = neon(process.env.DATABASE_URL);

const redis = (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN)
  ? new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    })
  : null;

function getRecipientIds() {
  const multi = process.env.TELEGRAM_CHAT_IDS;
  if (multi && multi.trim() !== '') {
    return multi.split(',').map(function(s){ return s.trim(); }).filter(Boolean);
  }
  const single = process.env.TELEGRAM_CHAT_ID;
  if (single && single.trim() !== '') return [single.trim()];
  return [];
}

async function notifyTelegram(payload) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const recipients = getRecipientIds();

  if (!token || recipients.length === 0) {
    console.log('[TG SKIP] missing token or recipients');
    return;
  }

  const lines = [
    '🎉 *New application — Start With Kunmi*',
    '',
    `*Name:* ${escapeMd(payload.name)}`,
    `*Country:* ${escapeMd(payload.country || '—')}`,
    `*Age:* ${escapeMd(payload.ageRange || '—')}`,
    `*Role:* ${escapeMd(payload.role || '—')}`,
    '',
    `*Working on:* ${truncate(payload.whatBuilding, 200)}`,
    `*Stuck on:* ${escapeMd(payload.currentChallenge || '—')}`,
    '',
    `_Open the admin page to review._`
  ];

  const text = lines.join('\n');

  await Promise.all(recipients.map(async function(chatId){
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: text,
          parse_mode: 'Markdown',
          disable_web_page_preview: true,
        }),
      });
      const body = await res.text();
      console.log('[TG RESULT]', chatId, res.status, body.slice(0, 200));
    } catch (err) {
      console.error('[TG FAIL]', chatId, err);
    }
  }));
}

const WHATSAPP_LINK = 'https://chat.whatsapp.com/CF1MCB0wQWN5HfKCblj2UX?s=cl&p=a&iam=2';

async function sendApplicantEmail(payload) {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;

  if (!user || !pass) {
    console.log('[EMAIL SKIP] missing GMAIL_USER or GMAIL_APP_PASSWORD');
    return;
  }

  try {
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 8000,
    });

    const firstName = (payload.name || '').split(' ')[0] || 'there';

    await transporter.sendMail({
      from: `"Start With Kunmi" <${user}>`,
      to: payload.email,
      subject: "You're in! Welcome to Start With Kunmi",
      text: `Hi ${firstName},

Kunmi here!

I'm reviewing applications right now, and I'm pleased to let you know that yours has been accepted into Start With Kunmi!

I'm really excited to have you join us.

Over the next 12 months, we'll be learning, building, creating and figuring things out together. I have so much to share with you, but you have to be in firsttt.

I don't want this mail to be too long.
Welcome to SWK. I can't wait to see you on the inside.

Join us here:
${WHATSAPP_LINK}

Talk to you soon!

Yours in mastery,
KunmiTheGreat!`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1C1038;font-size:16px;line-height:1.7;">
  <p style="margin:0 0 16px;">Hi ${escapeHtml(firstName)},</p>
  <p style="margin:0 0 16px;">Kunmi here!</p>
  <p style="margin:0 0 16px;">I'm reviewing applications right now, and I'm pleased to let you know that yours has been <strong>accepted into Start With Kunmi!</strong></p>
  <p style="margin:0 0 16px;"><strong>I'm really excited to have you join us.</strong></p>
  <p style="margin:0 0 16px;">Over the next <strong>12 months</strong>, we'll be learning, building, creating and figuring things out together. I have so much to share with you, but <strong>you have to be in firsttt.</strong></p>
  <p style="margin:0 0 24px;">I don't want this mail to be too long.<br><strong>Welcome to SWK. I can't wait to see you on the inside.</strong></p>
  <p style="margin:0 0 24px;"><a href="${WHATSAPP_LINK}" style="display:inline-block;background:#4A0D8F;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 28px;border-radius:10px;">Join us on WhatsApp</a></p>
  <p style="margin:0 0 24px;font-size:13px;color:#6E6660;">Button not working? Copy this link:<br><a href="${WHATSAPP_LINK}" style="color:#4A0D8F;">${WHATSAPP_LINK}</a></p>
  <p style="margin:0 0 4px;">Talk to you soon!</p>
  <p style="margin:0;">Yours in mastery,<br><strong>KunmiTheGreat!</strong></p>
</div>`,
    });

    console.log('[EMAIL SENT] to', payload.email);
  } catch (err) {
    console.error('[EMAIL FAIL]', err.message);
  }
}

function escapeMd(s) {
  if (!s) return '';
  return String(s).replace(/([_*`\[\]])/g, '\\$1');
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(s, n) {
  if (!s) return '';
  const clean = escapeMd(s);
  return clean.length > n ? clean.slice(0, n - 1) + '…' : clean;
}

async function checkRateLimit(ip) {
  if (!redis) return { limited: false };
  const key = `ratelimit:submit:${ip}`;
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 60);
    return { limited: count > 5 };
  } catch {
    return { limited: false };
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const ip = req.headers['x-forwarded-for'] || 'unknown';
  const { limited } = await checkRateLimit(ip);
  if (limited) {
    res.status(429).json({ error: 'Too many submissions. Please try again in a minute.' });
    return;
  }

  let body;
  try {
    body = typeof req.body === 'object' && req.body !== null ? req.body : await readJson(req);
  } catch {
    res.status(400).json({ error: 'Invalid request body' });
    return;
  }

  if (body.website && String(body.website).trim() !== '') {
    res.status(200).json({ success: true, id: null });
    return;
  }

  const required = ['name', 'email', 'whatsapp', 'country', 'whatBuilding', 'finalResponse'];
  for (const key of required) {
    if (!body[key] || String(body[key]).trim() === '') {
      res.status(400).json({ error: `Missing required field: ${key}` });
      return;
    }
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
    res.status(400).json({ error: 'Invalid email address' });
    return;
  }

  const emailNorm = String(body.email).trim().toLowerCase();
  let claimedInviteHash = null;
  const intake = await getIntake();
  if (!isOpen(intake)) {
    const rawInvite = typeof body.inviteToken === 'string' ? body.inviteToken : '';
    if (!/^[a-f0-9]{64}$/i.test(rawInvite)) {
      res.status(403).json({ error: 'Applications are closed. A valid private invitation is required.' });
      return;
    }
    claimedInviteHash = createHash('sha256').update(rawInvite).digest('hex');
    try {
      await sql`CREATE TABLE IF NOT EXISTS application_invites (
        token_hash TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`;
      const claimed = await sql`UPDATE application_invites
        SET used_at = NOW()
        WHERE token_hash = ${claimedInviteHash}
          AND email = ${emailNorm}
          AND used_at IS NULL
          AND expires_at > NOW()
        RETURNING token_hash`;
      if (!claimed.length) {
        res.status(403).json({ error: 'This invitation is invalid, expired, or has already been used.' });
        return;
      }
    } catch (err) {
      console.error('[submit] invitation validation failed:', err);
      res.status(500).json({ error: 'Could not validate the invitation. Please try again.' });
      return;
    }
  }
  const name = String(body.name).trim();
  const whatsapp = String(body.whatsapp).trim();
  const country = String(body.country).trim();
  const ageRange = body.ageRange || null;
  const role = body.role || null;
  const whatBuilding = String(body.whatBuilding).trim();
  const currentChallenge = body.currentChallenge || null;
  const finalResponse = String(body.finalResponse).trim();
  const source = body.source || 'website';

  try {
    const existing = await sql`
      SELECT id, submission_count FROM applications
      WHERE LOWER(email) = LOWER(${emailNorm})
      LIMIT 1
    `;

    let resultId;
    let wasDuplicate = false;

    if (existing.length > 0) {
      wasDuplicate = true;
      const prevCount = existing[0].submission_count || 1;
      await sql`
        UPDATE applications SET
          name = ${name}, whatsapp = ${whatsapp}, country = ${country},
          age_range = ${ageRange}, role = ${role},
          what_building = ${whatBuilding}, current_challenge = ${currentChallenge},
          final_response = ${finalResponse}, source = ${source},
          submission_count = ${prevCount + 1}, last_submitted_at = NOW()
        WHERE id = ${existing[0].id}
      `;
      resultId = existing[0].id;
    } else {
      const inserted = await sql`
        INSERT INTO applications (
          name, email, whatsapp, country, age_range, role,
          what_building, current_challenge, final_response, source,
          submission_count, last_submitted_at, status
        ) VALUES (
          ${name}, ${emailNorm}, ${whatsapp}, ${country}, ${ageRange}, ${role},
          ${whatBuilding}, ${currentChallenge}, ${finalResponse}, ${source},
          1, NOW(), 'accepted'
        ) RETURNING id
      `;
      resultId = inserted[0].id;
    }

    if (!wasDuplicate) {
      await notifyTelegram({
        name, country, ageRange, role, whatBuilding, currentChallenge
      });

      await sendApplicantEmail({
        email: emailNorm,
        name,
      });
    }

    res.status(200).json({ success: true, id: resultId, duplicate: wasDuplicate });
  } catch (err) {
    console.error('[submit] DB error:', err);
    if (claimedInviteHash) {
      try {
        await sql`UPDATE application_invites SET used_at = NULL
          WHERE token_hash = ${claimedInviteHash} AND used_at > NOW() - INTERVAL '2 minutes'`;
      } catch (releaseErr) {
        console.error('[submit] invitation release failed:', releaseErr);
      }
    }
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}

async function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}