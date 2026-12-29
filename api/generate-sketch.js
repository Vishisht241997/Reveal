var lib = require('./_lib/sketch.js');

// The sheet's script skips a payment it has already saved, but it only remembers it for 6 hours
var SHEET_REMEMBERS_S = 6 * 60 * 60;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!process.env.REPLICATE_API_TOKEN || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    return res.status(500).json({ error: 'Server configuration missing.' });
  }

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var paymentId = String(body.paymentId || '');

    // No payment, no sketch
    if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      return res.status(402).json({ error: 'Payment required.' });
    }

    var payRes = await lib.razorpayGet('payments/' + paymentId);
    if (!payRes.ok) {
      return payRes.notFound
        ? res.status(402).json({ error: 'Invalid payment ID.' })
        : res.status(503).json({ error: 'Could not check the payment right now.' });
    }
    var payment = payRes.data;
    if (!['captured', 'authorized'].includes(payment.status) || payment.currency !== 'INR' || !payment.order_id) {
      return res.status(402).json({ error: 'Payment not verified.' });
    }

    // The quiz answers come from the paid order, not from the browser,
    // so one payment can only ever produce its own sketch.
    var orderRes = await lib.razorpayGet('orders/' + encodeURIComponent(payment.order_id));
    if (!orderRes.ok) {
      return res.status(503).json({ error: 'Could not check the order right now.' });
    }
    // create-order.js sets the order's amount, so this also accepts orders made at an older price
    if (Number(payment.amount) < Number(orderRes.data.amount)) {
      return res.status(402).json({ error: 'Payment not verified.' });
    }
    var answers = orderRes.data.notes;
    if (!answers || Array.isArray(answers) || !answers.userName) {
      return res.status(402).json({ error: 'This payment has no Reveal quiz.' });
    }

    // A customer who comes back later gets the sketch again, but no second row in the sheets
    var isReturn = Date.now() / 1000 - Number(payment.created_at) > SHEET_REMEMBERS_S;

    // Record the payment even if the sketch fails
    var leadSaved = isReturn ? null : lib.markLeadPaid(answers, paymentId, 8000);

    var base64;
    try {
      base64 = await lib.generateSketch(answers);
    } catch (e) {
      // The new sheet is left untouched here, so the webhook knows it still has to make this sketch
      await leadSaved;
      return res.status(503).json({ error: 'Sketch generation failed.' });
    }

    // Saving also tells the webhook that this payment is done
    if (!isReturn) await Promise.all([leadSaved, lib.saveSketchRow(answers, paymentId, base64, 8000)]);

    return res.status(200).json({
      imageDataUrl: 'data:image/jpeg;base64,' + base64
    });
  } catch (err) {
    console.error('generate-sketch error:', err);
    return res.status(500).json({ error: 'Server error.' });
  }
};
