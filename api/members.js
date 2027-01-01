import { neon } from '@neondatabase/serverless';
import { verifyAdminSession } from './_admin-auth.js';
import { rateLimitRequest } from './_rate-limit.js';

const sql = neon(process.env.DATABASE_URL);
const FOUNDER = (process.env.FOUNDER_EMAIL || 'oluwabukunmidurosomo@gmail.com').toLowerCase();

function csvCell(v) {
  let s = String(v == null ? '' : v);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!await verifyAdminSession(req)) return res.status(401).json({ error: 'Unauthorized' });
  if (await rateLimitRequest(req, 'admin-members', 600, 60)) return res.status(429).json({ error: 'Too many requests. Please slow down.' });

  try {
    if (req.query.photo) {
      const rows = await sql`SELECT photo FROM members WHERE id = ${parseInt(req.query.photo, 10) || 0}`;
      if (!rows.length || !rows[0].photo) return res.status(404).end();
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).send(Buffer.from(rows[0].photo.split(',')[1], 'base64'));
    }

    const members = await sql`
      SELECT m.id, m.email, m.full_name, m.preferred_name, m.pronoun, m.birth_day, m.birth_month,
        (m.photo IS NOT NULL) AS has_photo, m.city, m.org, m.focus, m.main_skill, m.current_project,
        m.social_link, m.goal_12m, m.learn_three, m.skills_wanted, m.hours_per_week, m.challenge,
        m.learning_style, m.worth_it, m.want_to_build, m.projects_12m, m.can_offer, m.collab,
        m.wants_partner, m.availability, m.activities, m.heard_from, m.extra_note, m.question_for_kunmi,
        m.created_at, m.member_code, m.became_member_at, a.whatsapp, a.country, (LOWER(m.email) = ${FOUNDER}) AS founder
      FROM members m
      LEFT JOIN applications a ON LOWER(a.email) = LOWER(m.email)
      ORDER BY m.created_at DESC
    `;

    if (req.query.format === 'csv') {
      const cols = ['member_code', 'became_member_at', 'full_name', 'preferred_name', 'pronoun', 'email', 'whatsapp', 'country', 'city', 'birth_day', 'birth_month',
        'org', 'focus', 'main_skill', 'current_project', 'social_link', 'goal_12m', 'learn_three', 'skills_wanted',
        'hours_per_week', 'challenge', 'learning_style', 'worth_it', 'want_to_build', 'projects_12m', 'can_offer', 'collab',
        'wants_partner', 'availability', 'activities', 'heard_from', 'extra_note', 'question_for_kunmi', 'created_at'];
      const lines = [cols.join(',')].concat(members.map(m => cols.map(c => csvCell(m[c])).join(',')));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', 'attachment; filename="swk-members.csv"');
      return res.status(200).send(lines.join('\n'));
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ members });
  } catch (err) {
    console.error('[members] error:', err);
    return res.status(500).json({ error: 'Something went wrong' });
  }
}
