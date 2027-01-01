import { verifyAdminSession, isSameOriginRequest } from './_admin-auth.js';
import { rateLimitRequest } from './_rate-limit.js';
import { getIntake, isOpen, saveIntake } from './_intake.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  // Public: the website asks whether applications are open.
  if (req.method === 'GET') {
    const s = await getIntake();
    return res.status(200).json({ mode: s.mode, closeAt: s.closeAt || null, open: isOpen(s) });
  }

  // Admin only: change it from the dashboard.
  if (req.method === 'POST') {
    if (!await verifyAdminSession(req)) return res.status(401).json({ error: 'Unauthorized' });
    if (!isSameOriginRequest(req)) return res.status(403).json({ error: 'Invalid request origin' });
    if (await rateLimitRequest(req, 'admin-intake', 30, 60)) return res.status(429).json({ error: 'Too many requests. Please slow down.' });
    const b = (typeof req.body === 'object' && req.body) ? req.body : {};
    if (!['open', 'closed', 'auto'].includes(b.mode)) return res.status(400).json({ error: 'Choose open, closed or open until a date.' });
    let closeAt = null;
    if (b.mode === 'auto') {
      const t = Date.parse(b.closeAt);
      if (!t) return res.status(400).json({ error: 'Pick a close date and time.' });
      closeAt = new Date(t).toISOString();
    }
    try {
      await saveIntake({ mode: b.mode, closeAt });
      return res.status(200).json({ ok: true, mode: b.mode, closeAt, open: isOpen({ mode: b.mode, closeAt }) });
    } catch (err) {
      console.error('[intake] save error:', err);
      return res.status(500).json({ error: 'Could not save. Try again.' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
