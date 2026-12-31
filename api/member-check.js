import { rateLimitRequest } from './_rate-limit.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Invalid email' });
  if (await rateLimitRequest(req, 'member-check', 10, 3600, email)) return res.status(429).json({ error: 'Too many requests for this email. Try again later.' });
  // Keep this legacy endpoint privacy-preserving; ownership is established by the email-code flow.
  return res.status(200).json({ success: true });
}
