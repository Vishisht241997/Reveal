var cleanEmail = require('./_lib/email.js').cleanEmail;
var sign = require('./_lib/sign.js').sign;
var lib = require('./_lib/sketch.js');
var self = require('./_lib/self.js');
var readExtra = require('./_lib/report.js').readExtra;

// index.html shows this price, so change both together
var PRICE_RUPEES = 21;
// Three questions, offered after the report. Customers who have a soulmate sketch also get their own sketch. index.html shows it as selfPrice.
var SELF_PRICE_RUPEES = 49;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  var keyId = process.env.RAZORPAY_KEY_ID;
  var keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    return res.status(500).json({
      error: 'Vercel mein RAZORPAY_KEY_ID aur RAZORPAY_KEY_SECRET add karke Redeploy karein.'
    });
  }

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var answers = body.answers || {};

    var notes = {
      userName: String(answers.userName || '').slice(0, 100),
      dob: String(answers.dob || '').slice(0, 20),
      lookingFor: String(answers.lookingFor || '').slice(0, 20),
      rashi: String(answers.rashi || '').slice(0, 30),
      ageVibe: String(answers.ageVibe || '').slice(0, 20),
      auraVibe: String(answers.auraVibe || '').slice(0, 40),
      hairStyle: String(answers.hairStyle || '').slice(0, 20),
      loveLanguage: String(answers.loveLanguage || '').slice(0, 40),
      firstDate: String(answers.firstDate || '').slice(0, 40),
      goal: String(answers.goal || '').slice(0, 40),
      whatsappNumber: String(answers.whatsappNumber || '').slice(0, 30),
      // Birth time, birth place and the other newer answers. Razorpay allows 15 notes of 256 characters.
      extra: String(answers.extra || '').slice(0, 250),
      // Position and time zone of the birth place, and the first month of the calendar
      chart: String(answers.chart || '').slice(0, 60),
      // Optional: where the sketch is also emailed, and the language of that email
      email: cleanEmail(answers.email),
      lang: answers.lang === 'hi' ? 'hi' : 'en'
    };

    var amount = PRICE_RUPEES * 100;

    if (body.kind === 'self') {
      // Only for someone who has paid for a report. The photo is never part of the order.
      if (!await self.canSell()) return res.status(503).json({ error: 'Not available right now.' });
      var first = await lib.loadPaidOrder(String(body.paymentId || ''));
      if (first.error) return res.status(first.status).json({ error: first.error });
      notes = {
        kind: 'self',
        // How many questions come with it (ask.js). Older orders have none.
        questions: '3',
        forPayment: String(body.paymentId),
        userName: String(first.answers.userName).slice(0, 100),
        whatsappNumber: String(first.answers.whatsappNumber || '').slice(0, 30),
        lang: answers.lang === 'hi' ? 'hi' : 'en'
      };
      if (readExtra(first.answers.extra).status === 'Married') notes.married = 'yes';
      amount = SELF_PRICE_RUPEES * 100;
    }

    var auth = Buffer.from(keyId + ':' + keySecret).toString('base64');
    var orderRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Authorization': 'Basic ' + auth,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: amount,
        currency: 'INR',
        receipt: 'reveal_' + Date.now(),
        notes: notes
      })
    });

    var orderData = await orderRes.json();
    if (!orderRes.ok || !orderData.id) {
      return res.status(500).json({ error: (orderData.error && orderData.error.description) || 'Razorpay order failed.' });
    }

    return res.status(200).json({
      orderId: orderData.id,
      // Lets this browser ask find-payment.js about its own order later
      orderKey: sign('order|' + orderData.id),
      keyId: keyId,
      amount: amount
    });
  } catch (err) {
    return res.status(500).json({ error: 'Server error: ' + err.message });
  }
};
module.exports.PRICE_RUPEES = PRICE_RUPEES;
