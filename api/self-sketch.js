var self = require('./_lib/self.js');

// POST { paymentId, photo, redraw }: the customer's own sketch. Without a photo it only looks for one that was just drawn.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.REPLICATE_API_TOKEN || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    return res.status(500).json({ reason: 'busy' });
  }
  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var order = await self.loadSelfOrder(String(body.paymentId || ''));
    if (order.error) return res.status(order.status).json({ error: order.error, reason: 'busy' });
    var out = await self.drawSelf(order, self.cleanPhoto(body.photo), body.redraw === true);
    if (!out.base64) return res.status(out.status).json({ reason: out.reason });
    return res.status(200).json({ imageDataUrl: 'data:image/jpeg;base64,' + out.base64, redrawn: out.redrawn });
  } catch (err) {
    console.error('self-sketch error:', err.message);
    return res.status(500).json({ reason: 'busy' });
  }
};
