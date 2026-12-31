import { createAdminSession, clearAdminSessionCookie, isSameOriginRequest } from './_admin-auth.js';
import { rateLimitRequest } from './_rate-limit.js';

export const config = { runtime: 'edge' };

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < length; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}

export default async function handler(req) {
  if (req.method === 'DELETE') {
    if (!isSameOriginRequest(req)) return json({ error: 'Invalid request origin' }, 403);
    return json({ success: true }, 200, { 'set-cookie': clearAdminSessionCookie() });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!isSameOriginRequest(req)) return json({ error: 'Invalid request origin' }, 403);
  if (await rateLimitRequest(req, 'admin-login', 10, 900)) return json({ error: 'Too many login attempts. Wait 15 minutes and try again.' }, 429);

  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) {
    console.error('[admin-session] ADMIN_PASSWORD is not configured');
    return json({ error: 'Admin login is not configured' }, 500);
  }

  let body;
  try { body = await req.json(); } catch { return json({ error: 'Invalid request' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || JSON.stringify(body).length > 2000) return json({ error: 'Invalid request' }, 400);
  if (typeof body.password !== 'string' || body.password.length === 0 || body.password.length > 512 || !safeEqual(body.password, expected)) {
    return json({ error: 'Wrong password' }, 401);
  }

  try {
    const session = await createAdminSession();
    return json({ success: true }, 200, { 'set-cookie': session.cookie });
  } catch (err) {
    console.error('[admin-session] Could not create session:', err);
    return json({ error: 'Could not start admin session' }, 500);
  }
}
