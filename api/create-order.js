var lib = require('./_lib/sketch.js');
var offer = require('./_lib/offer.js');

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
    var notes = lib.cleanAnswers(body.answers);
    // The sketch shown blurred before payment, so the same one can be delivered
    var sketchId = offer.sketchIdFrom(body.sketchToken, lib.seedFor(notes));
    if (sketchId) notes.sketchId = sketchId;
    var amount = offer.priceFor(body.offerToken) * 100;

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
      keyId: keyId,
      amount: amount
    });
  } catch (err) {
    return res.status(500).json({ error: 'Server error: ' + err.message });
  }
};
