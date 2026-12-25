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
    var auth = Buffer.from(keyId + ':' + keySecret).toString('base64');
    var orderRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Authorization': 'Basic ' + auth,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: 2100,
        currency: 'INR',
        receipt: 'reveal_' + Date.now()
      })
    });

    var orderData = await orderRes.json();
    if (!orderRes.ok || !orderData.id) {
      return res.status(500).json({ error: (orderData.error && orderData.error.description) || 'Razorpay order failed.' });
    }

    return res.status(200).json({
      orderId: orderData.id,
      keyId: keyId,
      amount: 2100
    });
  } catch (err) {
    return res.status(500).json({ error: 'Server error: ' + err.message });
  }
};
