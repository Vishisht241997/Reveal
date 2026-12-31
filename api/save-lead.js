var waitUntil = require('@vercel/functions').waitUntil;
var cleanEmail = require('./_lib/email.js').cleanEmail;

var WAITS_MS = [2000, 4000];
// No new try after this, so a late lead is unlikely to land after the same customer's paid row
var LAST_TRY_MS = 25000;

// The sheet's script writes one row at a time and turns a lead away when the queue is long.
// Tries again only when the answer shows that nothing was written. After a timeout or a lost answer
// the row may already be there, so another try could add the same lead twice.
async function saveLead(url, lead) {
  var start = Date.now();
  for (var i = 0; ; i++) {
    var res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(40000),
      body: JSON.stringify(lead)
    });
    var text = await res.text(), data = null;
    try { data = JSON.parse(text); } catch (e) {}
    if (data && data.ok) return;
    var notWritten = data ? /\block\b/i.test(data.error || '') : res.status === 429 || /too many simultaneous|too many times/i.test(text);
    var problem = data ? data.error : 'HTTP ' + res.status;
    // Random extra time, so leads turned away together do not all come back together
    var wait = WAITS_MS[i] + Math.random() * 2000;
    if (!notWritten || i >= WAITS_MS.length || Date.now() - start + wait > LAST_TRY_MS) throw new Error(problem);
    console.warn('Lead not saved, trying again:', problem);
    await new Promise(function(r) { setTimeout(r, wait); });
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  var SHEET_URL = process.env.GOOGLE_SHEET_WEBHOOK_URL;
  if (!SHEET_URL) {
    return res.status(200).json({ ok: true, skipped: true });
  }

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var answers = body.answers || {};

    // Saved in the background, so the page's request ends at once
    waitUntil(saveLead(SHEET_URL, {
      status: 'Quiz Filled (Preview)',
      userName: answers.userName || '',
      dob: answers.dob || '',
      lookingFor: answers.lookingFor || '',
      rashi: answers.rashi || '',
      ageVibe: answers.ageVibe || '',
      auraVibe: answers.auraVibe || '',
      hairStyle: answers.hairStyle || '',
      loveLanguage: answers.loveLanguage || '',
      firstDate: answers.firstDate || '',
      goal: answers.goal || '',
      whatsappNumber: answers.whatsappNumber || '',
      extra: answers.extra || '',
      email: cleanEmail(answers.email),
      // Which ad, app or website the visitor came from. An older sheet script ignores it.
      source: String(body.source || '').slice(0, 80),
      paymentId: ''
    }).catch(function(err) {
      console.error('Lead not saved:', err.message);
    }));

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(200).json({ ok: false });
  }
};
