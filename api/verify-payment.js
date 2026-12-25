var crypto = require('crypto');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  var keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    return res.status(500).json({ error: 'Server secret missing.' });
  }

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var orderId = body.razorpay_order_id || '';
    var paymentId = body.razorpay_payment_id || '';
    var signature = body.razorpay_signature || '';

    if (!orderId || !paymentId || !signature) {
      return res.status(400).json({ verified: false, error: 'Missing payment fields.' });
    }

    var expected = crypto
      .createHmac('sha256', keySecret)
      .update(orderId + '|' + paymentId)
      .digest('hex');

    if (expected !== signature) {
      return res.status(400).json({ verified: false, error: 'Signature mismatch.' });
    }

    return res.status(200).json({ verified: true, paymentId: paymentId });
  } catch (err) {
    return res.status(500).json({ verified: false, error: err.message });
  }
};
