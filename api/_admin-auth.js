const COOKIE_NAME = 'swk_admin_session';
const SESSION_SECONDS = 60 * 60 * 12;

function cookieHeader(req) {
  if (req && req.headers && typeof req.headers.get === 'function') return req.headers.get('cookie') || '';
  return (req && req.headers && req.headers.cookie) || '';
}

function readCookie(req) {
  const raw = cookieHeader(req);
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === COOKIE_NAME) return part.slice(i + 1).trim();
  }
  return '';
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function signature(value, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
}

export async function createAdminSession() {
  const secret = process.env.ADMIN_PASSWORD;
  if (!secret) throw new Error('ADMIN_PASSWORD is not configured');
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const payload = String(expiresAt);
  const sig = bytesToBase64Url(await signature(payload, secret));
  return {
    value: payload + '.' + sig,
    cookie: COOKIE_NAME + '=' + encodeURIComponent(payload + '.' + sig) +
      '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + SESSION_SECONDS
  };
}

export async function verifyAdminSession(req) {
  const secret = process.env.ADMIN_PASSWORD;
  if (!secret) return false;
  const token = readCookie(req);
  const dot = token.indexOf('.');
  if (dot < 1) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expiresAt = Number(payload);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) return false;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    return await crypto.subtle.verify('HMAC', key, base64UrlToBytes(sig), new TextEncoder().encode(payload));
  } catch {
    return false;
  }
}

export function clearAdminSessionCookie() {
  return COOKIE_NAME + '=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
}

function requestHeader(req, name) {
  if (req && req.headers && typeof req.headers.get === 'function') return req.headers.get(name) || '';
  const headers = (req && req.headers) || {};
  return headers[name] || headers[name.toLowerCase()] || '';
}

// Protect cookie-authenticated state changes from cross-origin requests.
// SameSite=Strict is the primary browser control; Origin / Fetch Metadata
// checks provide a second independent check.
export function isSameOriginRequest(req) {
  const origin = requestHeader(req, 'origin');
  const fetchSite = String(requestHeader(req, 'sec-fetch-site')).toLowerCase();
  if (fetchSite === 'cross-site' || fetchSite === 'none') return false;

  if (origin) {
    try {
      const parsed = new URL(origin);
      const forwardedHost = requestHeader(req, 'x-forwarded-host');
      const host = String(forwardedHost || requestHeader(req, 'host')).split(',')[0].trim();
      const forwardedProto = requestHeader(req, 'x-forwarded-proto');
      const proto = String(forwardedProto || 'https').split(',')[0].trim();
      return !!host && parsed.origin === proto + '://' + host;
    } catch {
      return false;
    }
  }

  // Modern browsers send Fetch Metadata even when Origin is omitted.
  return fetchSite === 'same-origin';
}
