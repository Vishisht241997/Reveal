var cleanEmail = require('./_lib/email.js').cleanEmail;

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

    await fetch(SHEET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      body: JSON.stringify({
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
        paymentId: ''
      })
    });

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(200).json({ ok: false });
  }
};
