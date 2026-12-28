import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);
const s = (v, n = 500) => (v == null || String(v).trim() === '') ? null : String(v).trim().slice(0, n);
const list = (v) => Array.isArray(v) ? v.map(x => String(x).slice(0, 60)).slice(0, 12).join(', ') || null : null;
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const b = (typeof req.body === 'object' && req.body) ? req.body : {};
  if (s(b.website)) return res.status(200).json({ success: true });

  const email = (s(b.email, 200) || '').toLowerCase();
  const photo = (typeof b.photo === 'string' && b.photo.length < 150000 && /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(b.photo)) ? b.photo : null;
  const day = parseInt(b.birth_day, 10);
  const month = parseInt(b.birth_month, 10);

  if (!s(b.full_name, 120) || !s(b.preferred_name, 60) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please fill in your name, email and card name.' });
  }
  if (!photo) {
    return res.status(400).json({ error: 'Please add your photo.' });
  }
  if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= DAYS[month - 1])) {
    return res.status(400).json({ error: 'That birthday is not a real date.' });
  }

  try {
    const app = await sql`SELECT id FROM applications WHERE LOWER(email) = ${email} AND status = 'accepted' LIMIT 1`;
    if (app.length === 0) {
      return res.status(403).json({ error: 'We could not find a member with that email. Use the email you applied with.' });
    }

    await sql`
      INSERT INTO members (
        email, full_name, preferred_name, birth_day, birth_month, birthday_shoutout, photo,
        city, org, main_skill, current_project, social_link,
        goal_12m, skills_wanted, hours_per_week, challenge, learning_style,
        can_offer, availability, wants_partner, heard_from, message
      ) VALUES (
        ${email}, ${s(b.full_name, 120)}, ${s(b.preferred_name, 60)}, ${day}, ${month}, ${b.birthday_shoutout === 'Yes'}, ${photo},
        ${s(b.city, 100)}, ${s(b.org, 150)}, ${s(b.main_skill, 150)}, ${s(b.current_project)}, ${s(b.social_link, 200)},
        ${s(b.goal_12m)}, ${list(b.skills_wanted)}, ${s(b.hours_per_week, 40)}, ${s(b.challenge)}, ${s(b.learning_style, 60)},
        ${s(b.can_offer)}, ${list(b.availability)}, ${s(b.wants_partner, 20)}, ${s(b.heard_from, 60)}, ${s(b.message, 1000)}
      )
      ON CONFLICT ((LOWER(email))) DO UPDATE SET
        full_name = EXCLUDED.full_name, preferred_name = EXCLUDED.preferred_name,
        birth_day = EXCLUDED.birth_day, birth_month = EXCLUDED.birth_month,
        birthday_shoutout = EXCLUDED.birthday_shoutout, photo = EXCLUDED.photo, city = EXCLUDED.city, org = EXCLUDED.org,
        main_skill = EXCLUDED.main_skill, current_project = EXCLUDED.current_project,
        social_link = EXCLUDED.social_link, goal_12m = EXCLUDED.goal_12m,
        skills_wanted = EXCLUDED.skills_wanted, hours_per_week = EXCLUDED.hours_per_week,
        challenge = EXCLUDED.challenge, learning_style = EXCLUDED.learning_style,
        can_offer = EXCLUDED.can_offer, availability = EXCLUDED.availability,
        wants_partner = EXCLUDED.wants_partner, heard_from = EXCLUDED.heard_from,
        message = EXCLUDED.message, updated_at = NOW()
    `;
    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('[profile] error:', err);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
