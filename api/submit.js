import { neon } from '@neondatabase/serverless';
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
      subject: 'We received your application — Start With Kunmi',
      text: `Hi ${firstName},

Thanks for applying to Start With Kunmi. We've received your application and our team is reviewing it.

Here's what you told us you're working on:
"${payload.whatBuilding}"

We'll review your application within 24 hours and reach out if it's a fit.

Talk soon,
Kunmi The Great
Founder, Start With Kunmi`,
      html: `<p>Hi ${firstName},</p>
<p>Thanks for applying to <strong>Start With Kunmi</strong>. We've received your application and our team is reviewing it.</p>
<p>Here's what you told us you're working on:</p>
<blockquote>"${payload.whatBuilding}"</blockquote>
<p>We'll review your application within 24 hours and reach out if it's a fit.</p>
<p>Talk soon,<br><strong>Kunmi The Great</strong><br>Founder, Start With Kunmi</p>`,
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

  const emailNorm = String(body.email).trim();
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
          submission_count, last_submitted_at
        ) VALUES (
          ${name}, ${emailNorm}, ${whatsapp}, ${country}, ${ageRange}, ${role},
          ${whatBuilding}, ${currentChallenge}, ${finalResponse}, ${source},
          1, NOW()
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
        whatBuilding,
      });
    }

    res.status(200).json({ success: true, id: resultId, duplicate: wasDuplicate });
  } catch (err) {
    console.error('[submit] DB error:', err);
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