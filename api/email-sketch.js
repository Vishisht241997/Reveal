var crypto = require('crypto');
var lib = require('./_lib/sketch.js');
var mailer = require('./_lib/email.js');
var matches = require('./_lib/sign.js').matches;
var self = require('./_lib/self.js');
var reminder = require('./_lib/reminder.js');
var kundaliOnly = require('./_lib/report.js').kundaliOnly;

// ?job=reminders and ?job=stop: the reminder emails, see _lib/reminder.js. They live here because Vercel's plan allows 12 functions, and all are used.
// GET: can the site send emails? The page shows its email boxes only then.
// POST: emails a paid report, with its sketch if it has one, to the address typed on the result page, or with pair: true the frame with both sketches.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.query && req.query.job === 'reminders') return reminder.run(req, res);
  if (req.query && req.query.job === 'sample') return reminder.sample(req, res);
  if (req.query && req.query.job === 'audit') return reminder.audit(req, res);
  if (req.query && req.query.job === 'stop') return reminder.stop(req, res);
  if (req.method === 'GET') {
    var state = await mailer.checkScript();
    return res.status(200).json({ ready: state === 'ok', state: state, followups: mailer.hasFollowups() });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!mailer.isReady() || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return res.status(503).json({ ok: false });

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var paymentId = String(body.paymentId || '');
    var to = mailer.cleanEmail(body.email);
    if (!to) return res.status(400).json({ ok: false });

    if (body.pair === true) {
      var order = await self.loadSelfOrder(paymentId);
      if (order.error) return res.status(order.status).json({ ok: false });
      // The browser puts the frame together, so it cannot be checked here. The limit keeps this from being misused.
      var frame = self.cleanPhoto(body.image), mails = Number(order.notes.emails || 0);
      if (!frame) return res.status(400).json({ ok: false });
      if (mails >= self.MAX_EMAILS) return res.status(429).json({ ok: false });
      await self.saveNotes(order, { emails: String(mails + 1) });
      var ok = await mailer.sendSketchEmail({ to: to, answers: order.notes, lang: body.lang, paymentId: paymentId, base64: frame.replace(/^data:image\/jpeg;base64,/, ''), pair: true });
      return res.status(ok ? 200 : 502).json({ ok: ok });
    }

    var paid = await lib.loadPaidOrder(paymentId);
    if (paid.error) return res.status(paid.status).json({ ok: false });

    // A report without a sketch has no picture to check
    var base64 = '';
    if (!kundaliOnly(paid.answers)) {
      // The page sends back the sketch it shows. The key proves that it is the one we made for this payment.
      base64 = String(body.image || '').replace(/^data:image\/jpeg;base64,/, '');
      var hash = crypto.createHash('sha256').update(base64).digest('hex');
      if (!base64 || !matches('image|' + paymentId + '|' + hash, body.imageKey)) base64 = await lib.generateSketch(paid.answers);
    }

    var sent = await mailer.sendSketchEmail({ to: to, answers: paid.answers, lang: body.lang, paymentId: paymentId, base64: base64 });
    if (sent && !paid.isReturn) await lib.markLeadPaid(Object.assign({}, paid.answers, { email: to }), paymentId, 8000);
    return res.status(sent ? 200 : 502).json({ ok: sent });
  } catch (err) {
    console.error('email-sketch error:', err.message);
    return res.status(500).json({ ok: false });
  }
};
