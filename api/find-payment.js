var lib = require('./_lib/sketch.js');
var matches = require('./_lib/sign.js').matches;

// Tells a browser whether one of the orders it started was paid. This brings back a customer whose page
// closed or reloaded during the payment. The key from create-order.js proves that the order is theirs.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return res.status(500).json({ error: 'Server configuration missing.' });
  res.setHeader('Cache-Control', 'no-store');

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var orders = (Array.isArray(body.orders) ? body.orders : []).slice(0, 5).filter(function(o) {
      return o && /^order_[A-Za-z0-9]+$/.test(o.id) && matches('order|' + o.id, o.key);
    });
    var found = await Promise.all(orders.map(async function(o) {
      var r = await lib.razorpayGet('orders/' + o.id + '/payments');
      var paid = ((r.ok && r.data.items) || []).filter(function(p) { return p.status === 'captured' || p.status === 'authorized'; })[0];
      return paid ? { orderId: o.id, paymentId: paid.id } : null;
    }));
    return res.status(200).json({ paid: found.filter(Boolean)[0] || null });
  } catch (err) {
    return res.status(500).json({ error: 'Server error.' });
  }
};
