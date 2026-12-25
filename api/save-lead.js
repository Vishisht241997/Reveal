// File path: api/save-lead.js
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const SHEET_URL = process.env.GOOGLE_SHEET_WEBHOOK_URL;
  if (!SHEET_URL) {
    return res.status(200).json({ ok: true, skipped: true });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const answers = body.answers || {};

    await fetch(SHEET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      body: JSON.stringify({
        status: 'Quiz Filled (Preview)',
        ...answers,
        paymentId: ''
      })
    });

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(200).json({ ok: false });
  }
};
