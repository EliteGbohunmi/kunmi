import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);
let ready = null;

async function ensureTable() {
  if (!ready) {
    ready = sql`CREATE TABLE IF NOT EXISTS swk_api_rate_limits (
      bucket TEXT PRIMARY KEY,
      window_started_at TIMESTAMPTZ NOT NULL,
      hits INTEGER NOT NULL DEFAULT 0
    )`.then(async function() {
      await sql`DELETE FROM swk_api_rate_limits WHERE window_started_at < NOW() - INTERVAL '2 days'`;
    });
  }
  return ready;
}

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes)).map(x => x.toString(16).padStart(2, '0')).join('');
}

function header(req, name) {
  if (req && req.headers && typeof req.headers.get === 'function') return req.headers.get(name) || '';
  return (req && req.headers && req.headers[name]) || '';
}

export async function rateLimitKey(key, maxHits, windowSeconds) {
  await ensureTable();
  const bucket = await digest(String(key));
  const rows = await sql`INSERT INTO swk_api_rate_limits (bucket, window_started_at, hits)
    VALUES (${bucket}, NOW(), 1)
    ON CONFLICT (bucket) DO UPDATE SET
      hits = CASE
        WHEN swk_api_rate_limits.window_started_at <= NOW() - (${windowSeconds} * INTERVAL '1 second') THEN 1
        ELSE swk_api_rate_limits.hits + 1
      END,
      window_started_at = CASE
        WHEN swk_api_rate_limits.window_started_at <= NOW() - (${windowSeconds} * INTERVAL '1 second') THEN NOW()
        ELSE swk_api_rate_limits.window_started_at
      END
    RETURNING hits`;
  return Number(rows[0] && rows[0].hits || 0) > maxHits;
}

export async function rateLimitRequest(req, scope, maxHits, windowSeconds, extra = '') {
  const forwarded = header(req, 'x-forwarded-for');
  const ip = header(req, 'x-real-ip') || (forwarded ? forwarded.split(',')[0].trim() : 'unknown');

  // When a stable user identifier is available, do not apply the normal
  // per-user limit to the whole shared network. Keep a much higher network
  // ceiling for broad abuse, and enforce the normal limit per identifier.
  if (extra) {
    const networkBlocked = await rateLimitKey(scope + ':network:' + ip, maxHits * 20, windowSeconds);
    if (networkBlocked) return true;
    return rateLimitKey(scope + ':identity:' + String(extra).trim().toLowerCase(), maxHits, windowSeconds);
  }

  // Endpoints without a user identifier retain their IP-based protection.
  return rateLimitKey(scope + ':ip:' + ip, maxHits, windowSeconds);
}
