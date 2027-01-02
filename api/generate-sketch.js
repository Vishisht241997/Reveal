var crypto = require('crypto');
var waitUntil = require('@vercel/functions').waitUntil;
var lib = require('./_lib/sketch.js');
var mailer = require('./_lib/email.js');
var sign = require('./_lib/sign.js').sign;
var kundaliOnly = require('./_lib/report.js').kundaliOnly;

// Opens a paid order: records the payment, sends the email, and draws the sketch if the order bought one.
// Orders without a sketch get { reportOnly: true }; their page already has the report.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    return res.status(500).json({ error: 'Server configuration missing.' });
  }

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var paymentId = String(body.paymentId || '');

    var paid = await lib.loadPaidOrder(paymentId);
    if (paid.error) return res.status(paid.status).json({ error: paid.error });
    var answers = paid.answers;
    // A customer who comes back later gets the sketch again, but no second row in the sheets and no second email
    var isReturn = paid.isReturn;

    // Record the payment even if the sketch fails
    var leadSaved = isReturn ? null : lib.markLeadPaid(answers, paymentId, 8000);

    // The email goes out on its own, so the customer never waits for it
    var emailTo = !isReturn && mailer.isReady() ? mailer.cleanEmail(answers.email) : '';

    if (kundaliOnly(answers)) {
      if (emailTo) waitUntil(mailer.sendSketchEmail({ to: emailTo, answers: answers, lang: answers.lang, paymentId: paymentId, auto: true }));
      await leadSaved;
      return res.status(200).json({ reportOnly: true, emailTo: emailTo });
    }
    if (!process.env.REPLICATE_API_TOKEN) return res.status(500).json({ error: 'Server configuration missing.' });

    var base64;
    try {
      base64 = await lib.generateSketch(answers);
    } catch (e) {
      // The new sheet is left untouched here, so the webhook knows it still has to make this sketch
      await leadSaved;
      return res.status(503).json({ error: 'Sketch generation failed.' });
    }

    if (emailTo) waitUntil(mailer.sendSketchEmail({ to: emailTo, answers: answers, lang: answers.lang, paymentId: paymentId, base64: base64, auto: true }));

    // Saving also tells the webhook that this payment is done
    if (!isReturn) await Promise.all([leadSaved, lib.saveSketchRow(answers, paymentId, base64, 8000)]);

    return res.status(200).json({
      imageDataUrl: 'data:image/jpeg;base64,' + base64,
      // Lets this browser ask email-sketch.js to email exactly this picture
      imageKey: sign('image|' + paymentId + '|' + crypto.createHash('sha256').update(base64).digest('hex')),
      emailTo: emailTo
    });
  } catch (err) {
    console.error('generate-sketch error:', err);
    return res.status(500).json({ error: 'Server error.' });
  }
};
