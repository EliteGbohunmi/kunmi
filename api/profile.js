import { neon } from '@neondatabase/serverless';
import { createHash, randomBytes } from 'node:crypto';
import { rateLimitRequest } from './_rate-limit.js';

const sql = neon(process.env.DATABASE_URL);
const FOUNDER = (process.env.FOUNDER_EMAIL || 'oluwabukunmidurosomo@gmail.com').toLowerCase();
const PREFIX = process.env.MEMBER_PREFIX || '27'; // member numbers look like 27-001, 27-002 ...
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const s = (v, n = 1500) => (v == null || String(v).trim() === '') ? null : String(v).trim().slice(0, n);
const list = (v) => Array.isArray(v) ? (v.map(x => String(x).slice(0, 160)).slice(0, 16).join(', ') || null) : null;
const wat = (d) => new Date(d).toLocaleString('en-GB', {
  timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  hour: 'numeric', minute: '2-digit', hour12: true,
});

// Every question is required except the pronoun and the school or organisation.
const REQUIRED_TEXT = ['full_name', 'preferred_name', 'city', 'focus', 'main_skill', 'current_project', 'social_link',
  'goal_12m', 'learn_three', 'hours_per_week', 'challenge', 'learning_style', 'worth_it', 'want_to_build',
  'projects_12m', 'can_offer', 'collab', 'wants_partner', 'heard_from', 'extra_note', 'question_for_kunmi'];
const REQUIRED_LISTS = ['skills_wanted', 'availability', 'activities'];

// Sends the member to your Google Sheet (see google-sheet-script.gs). Never blocks saving if it fails.
async function pushToSheet(row) {
  const url = process.env.SHEET_WEBHOOK_URL;
  const secret = process.env.SHEET_SECRET;
  if (!url || !secret) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret, row }),
      redirect: 'follow',
      signal: ctrl.signal,
    });
    console.log('[sheet] status', r.status);
  } catch (err) {
    console.error('[sheet] failed:', err.message);
  } finally {
    clearTimeout(timer);
  }
}

async function ensureDeviceTable() {
  await sql`CREATE TABLE IF NOT EXISTS member_device_tokens (
    token_hash TEXT PRIMARY KEY, email TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ
  )`;
}
const hashDeviceToken = (token) => createHash('sha256').update(token).digest('hex');
const requestHeader = (req, name) => req?.headers?.get ? (req.headers.get(name) || '') : (req?.headers?.[name] || req?.headers?.[name.toLowerCase()] || '');
const splitStoredList = (value) => value ? String(value).split(',').map(x => x.trim()).filter(Boolean) : [];

async function getDeviceProfile(req, res) {
  const token = requestHeader(req, 'x-profile-device-token');
  if (!/^[a-f0-9]{64}$/i.test(token)) return res.status(401).json({ error: 'This device is not recognised.' });
  const tokenHash = hashDeviceToken(token);
  if (await rateLimitRequest(req, 'member-profile-device-read', 30, 3600, tokenHash)) return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  await ensureDeviceTable();
  const rows = await sql`SELECT m.* FROM members m JOIN member_device_tokens d ON LOWER(d.email) = LOWER(m.email)
    WHERE d.token_hash = ${tokenHash} AND d.revoked_at IS NULL LIMIT 1`;
  if (!rows.length) return res.status(401).json({ error: 'This device is no longer authorised.' });
  const m = rows[0];
  await sql`UPDATE member_device_tokens SET last_used_at = NOW() WHERE token_hash = ${tokenHash}`;
  return res.status(200).json({ success: true, code: m.member_code, became_at: m.became_member_at, profile: {
    full_name:m.full_name, preferred_name:m.preferred_name, email:m.email, pronoun:m.pronoun,
    birth_day:String(m.birth_day || ''), birth_month:String(m.birth_month || ''), photo:m.photo,
    city:m.city, org:m.org, focus:m.focus, main_skill:m.main_skill, current_project:m.current_project,
    social_link:m.social_link, goal_12m:m.goal_12m, learn_three:m.learn_three,
    skills_wanted:splitStoredList(m.skills_wanted), hours_per_week:m.hours_per_week, challenge:m.challenge,
    learning_style:m.learning_style, worth_it:m.worth_it, want_to_build:m.want_to_build,
    projects_12m:m.projects_12m, can_offer:m.can_offer, collab:m.collab, wants_partner:m.wants_partner,
    availability:splitStoredList(m.availability), activities:splitStoredList(m.activities),
    heard_from:m.heard_from, extra_note:m.extra_note, question_for_kunmi:m.question_for_kunmi
  }});
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') { try { return await getDeviceProfile(req, res); } catch (err) { console.error('[profile] device read error:', err); return res.status(500).json({ error: 'Could not load your saved profile.' }); } }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const b = (typeof req.body === 'object' && req.body) ? req.body : {};
  if (JSON.stringify(b).length > 200000) return res.status(413).json({ error: 'Profile submission is too large.' });
  if (s(b.website)) return res.status(200).json({ success: true });

  const deviceToken = requestHeader(req, 'x-profile-device-token');
  if (b.revoke_device === true) {
    if (!/^[a-f0-9]{64}$/i.test(deviceToken)) return res.status(401).json({ error: 'This device is not recognised.' });
    try {
      await ensureDeviceTable();
      const revoked = await sql`UPDATE member_device_tokens SET revoked_at = NOW()
        WHERE token_hash = ${hashDeviceToken(deviceToken)} AND revoked_at IS NULL RETURNING token_hash`;
      return revoked.length ? res.status(200).json({ success: true }) : res.status(401).json({ error: 'This device is already unauthorised.' });
    } catch (err) {
      console.error('[profile] device revoke error:', err);
      return res.status(500).json({ error: 'Could not disconnect this device.' });
    }
  }
  if (deviceToken && !/^[a-f0-9]{64}$/i.test(deviceToken)) return res.status(401).json({ error: 'This device is not recognised.' });
  let email = (s(b.email, 200) || '').toLowerCase();
  if (deviceToken) {
    await ensureDeviceTable();
    const authorised = await sql`SELECT email FROM member_device_tokens WHERE token_hash = ${hashDeviceToken(deviceToken)} AND revoked_at IS NULL LIMIT 1`;
    if (!authorised.length) return res.status(401).json({ error: 'This device is no longer authorised.' });
    email = String(authorised[0].email).toLowerCase();
  }
  if (email && await rateLimitRequest(req, 'member-profile-submit', 10, 3600, deviceToken ? hashDeviceToken(deviceToken) : email)) return res.status(429).json({ error: 'Too many profile submissions from this device or email. Please try again later.' });
  const photo = (typeof b.photo === 'string' && b.photo.length < 150000 && /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(b.photo)) ? b.photo : null;
  const day = parseInt(b.birth_day, 10);
  const month = parseInt(b.birth_month, 10);

  if (!deviceToken && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email.' });
  if (!photo) return res.status(400).json({ error: 'Please add your photo.' });
  if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= DAYS[month - 1])) {
    return res.status(400).json({ error: 'That birthday is not a real date.' });
  }
  if (REQUIRED_TEXT.some(k => !s(b[k])) || REQUIRED_LISTS.some(k => !list(b[k]))) {
    return res.status(400).json({ error: 'Please answer every required question.' });
  }

  try {
    const app = email === FOUNDER
      ? [{ whatsapp: null, country: null }]
      : await sql`SELECT whatsapp, country FROM applications WHERE LOWER(email) = ${email} AND status = 'accepted' LIMIT 1`;
    if (app.length === 0) {
      return res.status(403).json({ error: 'We could not find a member with that email. Use the email you applied with.' });
    }

    // Keep the same member number if they already have one. Only new members use up a number.
    const ex = await sql`SELECT member_code FROM members WHERE LOWER(email) = ${email} LIMIT 1`;
    let code = ex.length ? ex[0].member_code : null;
    if (!code) {
      if (email === FOUNDER) code = `${PREFIX}-001`;
      else {
        const n = await sql`SELECT nextval('member_seq') AS n`;
        code = `${PREFIX}-${String(n[0].n).padStart(3, '0')}`;
      }
    }

    const saved = await sql`
      INSERT INTO members (
        email, full_name, preferred_name, pronoun, birth_day, birth_month, birthday_shoutout, photo,
        city, org, focus, main_skill, current_project, social_link,
        goal_12m, learn_three, skills_wanted, hours_per_week, challenge, learning_style, worth_it,
        want_to_build, projects_12m, can_offer, collab,
        wants_partner, availability, activities, heard_from, extra_note, question_for_kunmi,
        member_code, became_member_at
      ) VALUES (
        ${email}, ${s(b.full_name, 120)}, ${s(b.preferred_name, 60)}, ${s(b.pronoun, 60)}, ${day}, ${month}, ${true}, ${photo},
        ${s(b.city, 150)}, ${s(b.org, 200)}, ${s(b.focus)}, ${s(b.main_skill)}, ${s(b.current_project)}, ${s(b.social_link)},
        ${s(b.goal_12m)}, ${s(b.learn_three)}, ${list(b.skills_wanted)}, ${s(b.hours_per_week, 60)}, ${s(b.challenge)}, ${s(b.learning_style, 100)}, ${s(b.worth_it)},
        ${s(b.want_to_build)}, ${s(b.projects_12m)}, ${s(b.can_offer)}, ${s(b.collab, 20)},
        ${s(b.wants_partner, 20)}, ${list(b.availability)}, ${list(b.activities)}, ${s(b.heard_from, 200)}, ${s(b.extra_note)}, ${s(b.question_for_kunmi)},
        ${code}, NOW()
      )
      ON CONFLICT ((LOWER(email))) DO UPDATE SET
        full_name = EXCLUDED.full_name, preferred_name = EXCLUDED.preferred_name, pronoun = EXCLUDED.pronoun,
        birth_day = EXCLUDED.birth_day, birth_month = EXCLUDED.birth_month, birthday_shoutout = EXCLUDED.birthday_shoutout,
        photo = EXCLUDED.photo, city = EXCLUDED.city, org = EXCLUDED.org, focus = EXCLUDED.focus,
        main_skill = EXCLUDED.main_skill, current_project = EXCLUDED.current_project, social_link = EXCLUDED.social_link,
        goal_12m = EXCLUDED.goal_12m, learn_three = EXCLUDED.learn_three, skills_wanted = EXCLUDED.skills_wanted,
        hours_per_week = EXCLUDED.hours_per_week, challenge = EXCLUDED.challenge, learning_style = EXCLUDED.learning_style,
        worth_it = EXCLUDED.worth_it, want_to_build = EXCLUDED.want_to_build, projects_12m = EXCLUDED.projects_12m,
        can_offer = EXCLUDED.can_offer, collab = EXCLUDED.collab, wants_partner = EXCLUDED.wants_partner,
        availability = EXCLUDED.availability, activities = EXCLUDED.activities, heard_from = EXCLUDED.heard_from,
        extra_note = EXCLUDED.extra_note, question_for_kunmi = EXCLUDED.question_for_kunmi,
        member_code = COALESCE(members.member_code, EXCLUDED.member_code),
        became_member_at = COALESCE(members.became_member_at, EXCLUDED.became_member_at),
        updated_at = NOW()
      RETURNING member_code, became_member_at, updated_at
    `;
    const m = saved[0];

    await pushToSheet({
      'Member No.': m.member_code,
      'Became a member (WAT)': wat(m.became_member_at),
      'Full name': s(b.full_name, 120),
      'Preferred name': s(b.preferred_name, 60),
      'Pronoun': s(b.pronoun, 60),
      'Email': email,
      'WhatsApp': app[0].whatsapp,
      'Country (application)': app[0].country,
      'Birthday': `${day} ${MONTHS[month - 1]}`,
      'City & country': s(b.city, 150),
      'School / organisation': s(b.org, 200),
      'Current focus': s(b.focus),
      'Skills & interests': s(b.main_skill),
      'Working on': s(b.current_project),
      'Social links': s(b.social_link),
      '12-month goal': s(b.goal_12m),
      'Three things to learn': s(b.learn_three),
      'Skills to develop': list(b.skills_wanted),
      'Hours per week': s(b.hours_per_week, 60),
      'Biggest challenge': s(b.challenge),
      'How they learn': s(b.learning_style, 100),
      '“Worth it” in 12 months': s(b.worth_it),
      'Wants to build': s(b.want_to_build),
      'Projects in 12 months': s(b.projects_12m),
      'Can offer': s(b.can_offer),
      'Collaboration': s(b.collab, 20),
      'Accountability partner': s(b.wants_partner, 20),
      'Best times': list(b.availability),
      'Activities': list(b.activities),
      'Heard about SWK from': s(b.heard_from, 200),
      'Anything else': s(b.extra_note),
      'Question for Kunmi': s(b.question_for_kunmi),
      'Photo': 'Yes',
      'Last updated (WAT)': wat(m.updated_at),
    });

    let returnedToken = deviceToken;
    if (!returnedToken) {
      returnedToken = randomBytes(32).toString('hex');
      await ensureDeviceTable();
      await sql`INSERT INTO member_device_tokens (token_hash, email, last_used_at) VALUES (${hashDeviceToken(returnedToken)}, ${email}, NOW())`;
    } else {
      await sql`UPDATE member_device_tokens SET last_used_at = NOW() WHERE token_hash = ${hashDeviceToken(returnedToken)} AND revoked_at IS NULL`;
    }
    return res.status(200).json({ success: true, code: m.member_code, became_at: m.became_member_at, device_token: returnedToken });
  } catch (err) {
    console.error('[profile] error:', err);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
