import { neon } from '@neondatabase/serverless';
import { verifyAdminSession } from './_admin-auth.js';
import { rateLimitRequest } from './_rate-limit.js';

export const config = { runtime: 'edge' };

const sql = neon(process.env.DATABASE_URL);

export default async function handler(req) {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);

  if (!await verifyAdminSession(req)) return json({ error: 'Unauthorized' }, 401);
  if (await rateLimitRequest(req, 'admin-submissions', 90, 60)) return json({ error: 'Too many requests. Please slow down.' }, 429);

  const url = new URL(req.url);
  const view = url.searchParams.get('view'); // 'inbox' | 'accepted' | 'rejected' | 'table' | null
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '20', 10), 1), 500);
  const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10), 0);

  try {
    // Counts for the three tabs, always returned
    const countsRes = await sql`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE seen = false)::int AS unseen,
        COUNT(*) FILTER (WHERE status IS NULL)::int AS unreviewed,
        COUNT(*) FILTER (WHERE status = 'accepted')::int AS accepted,
        COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected
      FROM applications
    `;

    const c = countsRes[0];
    const counts = {
      inbox: c.unreviewed || 0,
      accepted: c.accepted || 0,
      rejected: c.rejected || 0,
      unseen: c.unseen || 0,
      total: c.total || 0,
    };

    let rows;
    let totalForView;

    if (view === 'table') {
      rows = await sql`
        SELECT
          id, name, email, whatsapp, country,
          age_range, role, what_building, current_challenge,
          final_response, submitted_at, seen, status,
          submission_count, last_submitted_at
        FROM applications
        ORDER BY COALESCE(last_submitted_at, submitted_at) DESC, id DESC
      `;
      totalForView = rows.length;
    } else if (view === 'inbox') {
      totalForView = counts.inbox;
      rows = await sql`
        SELECT
          id, name, email, whatsapp, country,
          age_range, role, what_building, current_challenge,
          final_response, submitted_at, seen, status,
          submission_count, last_submitted_at
        FROM applications
        WHERE status IS NULL
        ORDER BY COALESCE(last_submitted_at, submitted_at) DESC, id DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
    } else if (view === 'accepted' || view === 'rejected') {
      totalForView = counts[view];
      rows = await sql`
        SELECT
          id, name, email, whatsapp, country,
          age_range, role, what_building, current_challenge,
          final_response, submitted_at, seen, status,
          submission_count, last_submitted_at
        FROM applications
        WHERE status = ${view}
        ORDER BY COALESCE(last_submitted_at, submitted_at) DESC, id DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
    } else {
      totalForView = counts.total;
      rows = await sql`
        SELECT
          id, name, email, whatsapp, country,
          age_range, role, what_building, current_challenge,
          final_response, submitted_at, seen, status,
          submission_count, last_submitted_at
        FROM applications
        ORDER BY COALESCE(last_submitted_at, submitted_at) DESC, id DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
    }

    return json({
      total: totalForView,
      counts,
      limit,
      offset,
      hasMore: offset + rows.length < totalForView,
      applications: rows,
    }, 200);
  } catch (err) {
    console.error('[submissions] DB error:', err);
    return json({ error: 'Could not load applications' }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}