// Adds one to today's count in the leads sheet's "Ginti" tab and marks the step on the visitor's own row. The payment never waits for this.
var STEPS = ['page', 'button', 'popup', 'closed', 'failed'];
var RECHECK_MS = 5 * 60 * 1000;

// The older sheet script would save a count as a lead, so first ask whether the script knows about counts
var checkedAt = 0;
var check = null;
var ready = false;
function scriptCounts(url) {
  if (check && (ready || Date.now() - checkedAt < RECHECK_MS)) return check;
  checkedAt = Date.now();
  check = fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(8000) }).then(async function(r) {
    ready = r.ok && (await r.text()).indexOf('counts-v1') !== -1;
    return ready;
  }).catch(function() { return false; });
  return check;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    var url = process.env.GOOGLE_SHEET_WEBHOOK_URL;
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    if (STEPS.indexOf(body.step) === -1) return res.status(400).json({ ok: false });
    if (!url || !(await scriptCounts(url))) return res.status(200).json({ ok: true, skipped: true });
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ count: body.step, whatsappNumber: String(body.whatsappNumber || '').slice(0, 30) })
    });
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(200).json({ ok: false });
  }
};
