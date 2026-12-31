var lib = require('./_lib/sketch.js');
var matches = require('./_lib/sign.js').matches;
var report = require('./_lib/report.js');

// The pay button in the reminder email carries one unpaid order and its key. This gives the page that order's
// quiz answers, so the customer pays the same order without the quiz. An order can only be paid once.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  res.setHeader('Cache-Control', 'no-store');
  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}), id = String(body.id || '');
    if (!/^order_[A-Za-z0-9]+$/.test(id) || !matches('order|' + id, body.key)) return res.status(404).json({ error: 'Not found.' });
    var order = await lib.razorpayGet('orders/' + id), notes = order.ok && order.data.notes;
    if (!order.ok) return res.status(503).json({ error: 'Not available right now.' });
    if (!notes || Array.isArray(notes) || !notes.userName || notes.kind) return res.status(404).json({ error: 'Not found.' });
    var answers = Object.assign({}, notes, report.readExtra(notes.extra), report.readChart(notes.chart));
    delete answers.extra; delete answers.chart; delete answers.lang;
    return res.status(200).json({
      answers: answers, lang: notes.lang === 'hi' ? 'hi' : 'en', paid: order.data.status === 'paid',
      order: { orderId: id, orderKey: String(body.key), keyId: process.env.RAZORPAY_KEY_ID, amount: order.data.amount }
    });
  } catch (err) {
    return res.status(500).json({ error: 'Server error.' });
  }
};
