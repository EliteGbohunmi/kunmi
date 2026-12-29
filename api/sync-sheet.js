import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const wat = (d) => new Date(d).toLocaleString('en-GB', {
  timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  hour: 'numeric', minute: '2-digit', hour12: true,
});

export default async function handler(req, res) {
  const url = process.env.SHEET_WEBHOOK_URL;
  const secret = process.env.SHEET_SECRET;
  if (!url || !secret) return res.status(500).json({ error: 'Sheet settings are missing in Vercel' });
  if (req.query.code !== secret) return res.status(401).json({ error: 'Unauthorized' });

  const rows = await sql`
    SELECT m.member_code, m.became_member_at, m.updated_at, m.full_name, m.preferred_name, m.pronoun, m.email,
      m.birth_day, m.birth_month, m.city, m.org, m.focus, m.main_skill, m.current_project, m.social_link,
      m.goal_12m, m.learn_three, m.skills_wanted, m.hours_per_week, m.challenge, m.learning_style, m.worth_it,
      m.want_to_build, m.projects_12m, m.can_offer, m.collab, m.wants_partner, m.availability, m.activities,
      m.heard_from, m.extra_note, m.question_for_kunmi, (m.photo IS NOT NULL) AS has_photo,
      a.whatsapp, a.country
    FROM members m
    LEFT JOIN applications a ON LOWER(a.email) = LOWER(m.email)
    ORDER BY m.became_member_at
  `;

  let sent = 0;
  const failed = [];
  for (const m of rows) {
    const row = {
      'Member No.': m.member_code,
      'Became a member (WAT)': wat(m.became_member_at),
      'Full name': m.full_name,
      'Preferred name': m.preferred_name,
      'Pronoun': m.pronoun,
      'Email': m.email,
      'WhatsApp': m.whatsapp,
      'Country (application)': m.country,
      'Birthday': `${m.birth_day} ${MONTHS[m.birth_month - 1]}`,
      'City & country': m.city,
      'School / organisation': m.org,
      'Current focus': m.focus,
      'Skills & interests': m.main_skill,
      'Working on': m.current_project,
      'Social links': m.social_link,
      '12-month goal': m.goal_12m,
      'Three things to learn': m.learn_three,
      'Skills to develop': m.skills_wanted,
      'Hours per week': m.hours_per_week,
      'Biggest challenge': m.challenge,
      'How they learn': m.learning_style,
      '“Worth it” in 12 months': m.worth_it,
      'Wants to build': m.want_to_build,
      'Projects in 12 months': m.projects_12m,
      'Can offer': m.can_offer,
      'Collaboration': m.collab,
      'Accountability partner': m.wants_partner,
      'Best times': m.availability,
      'Activities': m.activities,
      'Heard about SWK from': m.heard_from,
      'Anything else': m.extra_note,
      'Question for Kunmi': m.question_for_kunmi,
      'Photo': m.has_photo ? 'Yes' : '',
      'Last updated (WAT)': wat(m.updated_at),
    };
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ secret, row }),
        redirect: 'follow',
        signal: AbortSignal.timeout(6000),
      });
      const text = await r.text();
      if (text.includes('"ok":true')) sent++;
      else failed.push(m.member_code || m.email);
    } catch (err) {
      failed.push(m.member_code || m.email);
    }
  }
  return res.status(200).json({ total: rows.length, sent, failed });
}