var lib = require('./_lib/sketch.js');
var matches = require('./_lib/sign.js').matches;
var report = require('./_lib/report.js');

// The pay button in the reminder email carries one unpaid order and its key. This gives the page that order's
// quiz answers, so the customer pays the same order without the quiz. An order can only be paid once.
async function openLink(link, res) {
  var id = String(link.id || '');
  if (!/^order_[A-Za-z0-9]+$/.test(id) || !matches('order|' + id, link.key)) return res.status(404).json({ error: 'Not found.' });
  var got = await Promise.all([lib.razorpayGet('orders/' + id), lib.razorpayGet('orders/' + id + '/payments')]);
  if (!got[0].ok || !got[1].ok) return res.status(503).json({ error: 'Not available right now.' });
  var notes = got[0].data.notes;
  if (!notes || Array.isArray(notes) || !notes.userName || notes.kind) return res.status(404).json({ error: 'Not found.' });
  var answers = Object.assign({}, notes, report.readExtra(notes.extra), report.readChart(notes.chart));
  delete answers.extra; delete answers.chart; delete answers.lang;
  return res.status(200).json({
    answers: answers, lang: notes.lang === 'hi' ? 'hi' : 'en', paid: got[0].data.status === 'paid' || got[1].data.items.some(lib.isPaid),
    order: { orderId: id, orderKey: String(link.key), keyId: process.env.RAZORPAY_KEY_ID, amount: got[0].data.amount }
  });
}

// Tells a browser whether one of the orders it started was paid. This brings back a customer whose page
// closed or reloaded during the payment. The key from create-order.js proves that the order is theirs.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return res.status(500).json({ error: 'Server configuration missing.' });
  res.setHeader('Cache-Control', 'no-store');

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    if (body.link) return await openLink(body.link, res);
    var orders = (Array.isArray(body.orders) ? body.orders : []).slice(0, 5).filter(function(o) {
      return o && /^order_[A-Za-z0-9]+$/.test(o.id) && matches('order|' + o.id, o.key);
    });
    var found = await Promise.all(orders.map(async function(o) {
      var r = await lib.razorpayGet('orders/' + o.id + '/payments');
      var paid = ((r.ok && r.data.items) || []).filter(lib.isPaid)[0];
      return paid ? { orderId: o.id, paymentId: paid.id } : null;
    }));
    return res.status(200).json({ paid: found.filter(Boolean)[0] || null });
  } catch (err) {
    return res.status(500).json({ error: 'Server error.' });
  }
};
