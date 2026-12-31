import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);

// Used until you change it from the dashboard: open until midnight on 31 December (Lagos time).
export const DEFAULT_INTAKE = { mode: 'auto', closeAt: '2027-01-01T00:00:00+01:00' };

export async function getIntake() {
  try {
    const r = await sql`SELECT value FROM settings WHERE key = 'intake'`;
    if (r.length && r[0].value) return Object.assign({}, DEFAULT_INTAKE, r[0].value);
  } catch (e) { /* settings table not created yet, use the default */ }
  return DEFAULT_INTAKE;
}

// mode 'open' = always open, 'closed' = waitlist only, 'auto' = open until closeAt
export function isOpen(s, now = Date.now()) {
  if (s.mode === 'open') return true;
  if (s.mode === 'closed') return false;
  return !s.closeAt || now < new Date(s.closeAt).getTime();
}

export async function saveIntake(value) {
  await sql`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`INSERT INTO settings (key, value) VALUES ('intake', ${JSON.stringify(value)}::jsonb)
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
}
