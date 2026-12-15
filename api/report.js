// api/report.js
// Saves a user's report of a post, comment or person and emails it for review.
// Apple requires reports on user-generated content to be acted on within 24 hours.

const SUPABASE_URL = 'https://olhpiqxxofcwlkpvimug.supabase.co';
const REVIEW_EMAIL = 'burleson.matthew@gmail.com';
const REASONS = ['Spam', 'Harassment or hate', 'Inappropriate or sexual content', 'False or misleading', 'Something else'];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
  const token = authHeader.slice(7);
  const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const admin = { 'apikey': SERVICE_ROLE_KEY, 'Authorization': `Bearer ${SERVICE_ROLE_KEY}` };

  try {
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { 'apikey': SERVICE_ROLE_KEY, 'Authorization': `Bearer ${token}` }
    });
    if (!userRes.ok) return res.status(401).json({ error: 'Invalid token' });
    const reporter = await userRes.json();

    const { postId, commentId, reportedUserId, reason, details } = req.body || {};
    if (!REASONS.includes(reason)) return res.status(400).json({ error: 'Pick a reason' });
    if (!postId && !commentId && !reportedUserId) return res.status(400).json({ error: 'Nothing to report' });

    // Snapshot what was reported so it can be reviewed even if it's edited or deleted
    let snapshot = '';
    let authorId = reportedUserId || null;
    const read = async (table, id) => {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}&select=body,user_id`, {
        headers: { ...admin, 'Accept-Profile': 'stillwaters' }
      });
      return r.ok ? (await r.json())[0] : null;
    };
    if (commentId) { const c = await read('comments', commentId); if (c) { snapshot = c.body; authorId = authorId || c.user_id; } }
    else if (postId) { const p = await read('posts', postId); if (p) { snapshot = p.body; authorId = authorId || p.user_id; } }

    const insert = await fetch(`${SUPABASE_URL}/rest/v1/reports`, {
      method: 'POST',
      headers: { ...admin, 'Content-Type': 'application/json', 'Content-Profile': 'stillwaters', 'Prefer': 'return=minimal' },
      body: JSON.stringify({
        reporter_id: reporter.id,
        reported_user_id: authorId,
        post_id: postId || null,
        comment_id: commentId || null,
        reason,
        details: (details || '').slice(0, 1000) || null,
        content_snapshot: (snapshot || '').slice(0, 5000) || null
      })
    });
    if (!insert.ok) {
      console.error('Report insert failed:', insert.status, await insert.text());
      return res.status(500).json({ error: 'Could not save report' });
    }

    // Email for review (best effort — the report is already saved)
    if (process.env.RESEND_API_KEY) {
      const plain = (snapshot || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.RESEND_API_KEY}` },
        body: JSON.stringify({
          from: 'Still Waters <noreply@by-still-waters.com>',
          to: REVIEW_EMAIL,
          subject: `Report: ${reason}`,
          text: [
            `Reason: ${reason}`,
            details ? `Details: ${details}` : '',
            `Reported by: ${reporter.email || reporter.id}`,
            `Author user id: ${authorId || 'unknown'}`,
            postId ? `Post id: ${postId}` : '',
            commentId ? `Comment id: ${commentId}` : '',
            plain ? `\nContent:\n${plain}` : '',
            '\nReview it in the admin dashboard within 24 hours.'
          ].filter(Boolean).join('\n')
        })
      }).catch(err => console.error('Report email failed:', err));
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Report error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
