import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);
const FOUNDER = (process.env.FOUNDER_EMAIL || 'oluwabukunmidurosomo@gmail.com').toLowerCase();
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const s = (v, n = 1500) => (v == null || String(v).trim() === '') ? null : String(v).trim().slice(0, n);
const list = (v) => Array.isArray(v) ? (v.map(x => String(x).slice(0, 160)).slice(0, 16).join(', ') || null) : null;

// Every question is required except these two.
const REQUIRED_TEXT = ['full_name', 'preferred_name', 'city', 'focus', 'main_skill', 'current_project', 'social_link',
  'goal_12m', 'learn_three', 'hours_per_week', 'challenge', 'learning_style', 'worth_it', 'want_to_build',
  'projects_12m', 'can_offer', 'collab', 'wants_partner', 'heard_from', 'extra_note', 'question_for_kunmi'];
const REQUIRED_LISTS = ['skills_wanted', 'availability', 'activities'];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const b = (typeof req.body === 'object' && req.body) ? req.body : {};
  if (s(b.website)) return res.status(200).json({ success: true });

  const email = (s(b.email, 200) || '').toLowerCase();
  const photo = (typeof b.photo === 'string' && b.photo.length < 150000 && /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(b.photo)) ? b.photo : null;
  const day = parseInt(b.birth_day, 10);
  const month = parseInt(b.birth_month, 10);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email.' });
  if (!photo) return res.status(400).json({ error: 'Please add your photo.' });
  if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= DAYS[month - 1])) {
    return res.status(400).json({ error: 'That birthday is not a real date.' });
  }
  if (REQUIRED_TEXT.some(k => !s(b[k])) || REQUIRED_LISTS.some(k => !list(b[k]))) {
    return res.status(400).json({ error: 'Please answer every required question.' });
  }

  try {
    const app = email === FOUNDER ? [1] : await sql`SELECT id FROM applications WHERE LOWER(email) = ${email} AND status = 'accepted' LIMIT 1`;
    if (app.length === 0) {
      return res.status(403).json({ error: 'We could not find a member with that email. Use the email you applied with.' });
    }

    const saved = await sql`
      INSERT INTO members (
        email, full_name, preferred_name, pronoun, birth_day, birth_month, birthday_shoutout, photo,
        city, org, focus, main_skill, current_project, social_link,
        goal_12m, learn_three, skills_wanted, hours_per_week, challenge, learning_style, worth_it,
        want_to_build, projects_12m, can_offer, collab,
        wants_partner, availability, activities, heard_from, extra_note, question_for_kunmi
      ) VALUES (
        ${email}, ${s(b.full_name, 120)}, ${s(b.preferred_name, 60)}, ${s(b.pronoun, 60)}, ${day}, ${month}, ${true}, ${photo},
        ${s(b.city, 150)}, ${s(b.org, 200)}, ${s(b.focus)}, ${s(b.main_skill)}, ${s(b.current_project)}, ${s(b.social_link)},
        ${s(b.goal_12m)}, ${s(b.learn_three)}, ${list(b.skills_wanted)}, ${s(b.hours_per_week, 60)}, ${s(b.challenge)}, ${s(b.learning_style, 100)}, ${s(b.worth_it)},
        ${s(b.want_to_build)}, ${s(b.projects_12m)}, ${s(b.can_offer)}, ${s(b.collab, 20)},
        ${s(b.wants_partner, 20)}, ${list(b.availability)}, ${list(b.activities)}, ${s(b.heard_from, 200)}, ${s(b.extra_note)}, ${s(b.question_for_kunmi)}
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
        extra_note = EXCLUDED.extra_note, question_for_kunmi = EXCLUDED.question_for_kunmi, updated_at = NOW()
      RETURNING id
    `;
    return res.status(200).json({ success: true, number: saved[0].id + 1 });
  } catch (err) {
    console.error('[profile] error:', err);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
