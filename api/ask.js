var waitUntil = require('@vercel/functions').waitUntil;
var ask = require('./_lib/ask.js');
var self = require('./_lib/self.js');
var lib = require('./_lib/sketch.js');

// POST { paymentId, n, question, before, lang }: the answer to question n of a paid ₹49 order.
// Returns { kind, short, why, months, tip, asked } or { reason }. asked: how many of the three are used up.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.REPLICATE_API_TOKEN || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return res.status(500).json({ reason: 'busy' });
  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var paymentId = String(body.paymentId || ''), n = Number(body.n), lang = body.lang === 'hi' ? 'hi' : 'en';
    var question = ask.clean(body.question, ask.MAX_QUESTION);
    var before = (Array.isArray(body.before) ? body.before : []).slice(-2).map(function(b) { return { q: ask.clean(b && b.q, ask.MAX_QUESTION), a: ask.clean(b && b.a, 400) }; });
    if (question.length < 3) return res.status(400).json({ reason: 'empty' });

    var order = await self.loadSelfOrder(paymentId);
    if (order.error) return res.status(order.status).json({ error: order.error, reason: 'busy' });
    var notes = order.notes, asked = Number(notes.asked || 0), starts = Number(notes.askStarts || 0);
    // Payments from before the questions existed bought only the sketch
    if (!notes.questions || !(n >= 1 && n <= ask.QUESTIONS && n <= asked + 1)) return res.status(403).json({ reason: 'used', asked: asked });
    if (!starts) waitUntil(self.recordPaid(notes, paymentId));

    var first = await lib.loadPaidOrder(String(notes.forPayment));
    if (first.error) return res.status(first.status).json({ reason: 'busy' });
    // One page serves many customers, so take everything from it before the first wait
    var page = ask.pageFor(first.answers, lang), now = ask.today(), facts = page.questionFacts(now), help = page.needsHelp(question);
    if (help) return res.status(200).json({ kind: help, asked: asked });
    if (!facts) return res.status(500).json({ reason: 'busy' });

    // Answered a moment ago, but the answer got lost on the way
    if (n <= asked && notes['ask' + n]) {
      var kept = ask.readAnswer(await self.findOutput(notes['ask' + n]), facts.months);
      if (kept) return res.status(200).json(Object.assign(kept, { asked: asked }));
    }

    var input = ask.buildInput(facts, question, before, lang, now), deadline = Date.now() + ask.BUDGET_MS;
    for (var i = 0; i < 2; i++) {
      if (starts >= ask.MAX_STARTS) return res.status(403).json({ reason: 'used', asked: asked });
      starts++;
      await self.saveNotes(order, { askStarts: String(starts) });
      try {
        var done = await ask.predict(ask.MODEL, input, deadline);
        var answer = ask.readAnswer(done.output, facts.months);
        if (!answer) throw new Error('unusable answer');
        if (answer.kind === 'answer') {
          var saved = { asked: String(Math.max(asked, n)) };
          saved['ask' + n] = String(done.id);
          await self.saveNotes(order, saved);
          asked = Math.max(asked, n);
        }
        return res.status(200).json(Object.assign(answer, { asked: asked }));
      } catch (e) {
        // Never the question itself
        console.error('Question not answered:', e.message);
        if (e.permanent || Date.now() + 8000 > deadline) break;
      }
    }
    return res.status(503).json({ reason: 'busy', asked: asked });
  } catch (err) {
    console.error('ask error:', err.message);
    return res.status(500).json({ reason: 'busy' });
  }
};
