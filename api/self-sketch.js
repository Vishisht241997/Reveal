var waitUntil = require('@vercel/functions').waitUntil;
var self = require('./_lib/self.js');

// GET: is the own sketch on sale? The page shows its offer only then.
// POST { paymentId, photo, redraw }: the customer's own sketch. Without a photo it only looks for one that was just drawn.
// POST { paymentId, frame, redrawn }: the picture with both sketches, which the browser puts together, for our records.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return res.status(200).json({ ready: await self.canSell() });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.REPLICATE_API_TOKEN || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    return res.status(500).json({ reason: 'busy' });
  }
  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var paymentId = String(body.paymentId || '');
    var order = await self.loadSelfOrder(paymentId);
    if (order.error) return res.status(order.status).json({ error: order.error, reason: 'busy' });
    if (body.frame) {
      var frame = self.cleanPhoto(body.frame);
      if (!frame) return res.status(400).json({ ok: false });
      var saved = await self.savePicture(order.notes, paymentId, 'frame', body.redrawn === true, frame.replace(/^data:image\/jpeg;base64,/, ''));
      return res.status(saved ? 200 : 502).json({ ok: saved });
    }
    // The sheets are filled in the background, so the customer never waits for them
    waitUntil(self.recordPaid(order.notes, paymentId));
    var out = await self.drawSelf(order, self.cleanPhoto(body.photo), body.redraw === true);
    if (!out.base64) return res.status(out.status).json({ reason: out.reason });
    waitUntil(self.savePicture(order.notes, paymentId, 'self', out.redrawn, out.base64));
    return res.status(200).json({ imageDataUrl: 'data:image/jpeg;base64,' + out.base64, redrawn: out.redrawn });
  } catch (err) {
    console.error('self-sketch error:', err.message);
    return res.status(500).json({ reason: 'busy' });
  }
};
