var crypto = require('crypto');

// Inside the Instagram and Facebook apps the customer pays on Razorpay's own page (openPaymentPage in index.html),
// and Razorpay sends them back here. This only picks the page to show: the sketch still opens
// through find-payment.js and generate-sketch.js, which ask Razorpay itself.
module.exports = async function handler(req, res) {
  var result = 'cancelled';
  if (req.method === 'POST') {
    result = 'failed';
    try {
      var body = typeof req.body === 'string' ? Object.fromEntries(new URLSearchParams(req.body)) : (req.body || {});
      var expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '')
        .update(body.razorpay_order_id + '|' + body.razorpay_payment_id)
        .digest('hex');
      if (process.env.RAZORPAY_KEY_SECRET && body.razorpay_payment_id && body.razorpay_signature === expected) result = 'done';
    } catch (e) {}
  }
  res.setHeader('Cache-Control', 'no-store');
  // 303 turns Razorpay's POST into a normal page visit. No payment id in the address, because the Pixel sends the address to Meta.
  res.setHeader('Location', '/?payment=' + result);
  return res.status(303).end();
};
