var sharp = require('sharp');
var lib = require('./_lib/sketch.js');
var offer = require('./_lib/offer.js');

// Makes the customer's real sketch before payment, but sends back only a picture 24 pixels wide.
// The clear one stays with Replicate until the payment is verified in generate-sketch.js.

var ALLOWED = {
  lookingFor: ['Male', 'Female'],
  ageVibe: ['18-24', '25-30', '31-36', '36+'],
  auraVibe: ['Warm & Kind', 'Sharp & Mysterious', 'Traditional & Graceful', 'Modern & Creative'],
  hairStyle: ['wavy', 'classic', 'curly', 'simple']
};

// Every preview costs money, so stop when too many are being made.
var MAX_PER_IP = 20;          // per 10 minutes; many Indian mobile users share one IP
var IP_WINDOW_MS = 10 * 60 * 1000;
var BUSY_WINDOW_MS = 10 * 60 * 1000; // no new previews if the last 100 sketches were all made within this time

var hits = new Map(); // per server instance, so this is only a first barrier
function tooManyFrom(ip) {
  var now = Date.now();
  if (hits.size > 5000) hits.clear();
  var recent = (hits.get(ip) || []).filter(function(t) { return now - t < IP_WINDOW_MS; });
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > MAX_PER_IP;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.REPLICATE_API_TOKEN || !process.env.RAZORPAY_KEY_SECRET) {
    return res.status(500).json({ error: 'Server configuration missing.' });
  }
  res.setHeader('Cache-Control', 'no-store');

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var answers = lib.cleanAnswers(body.answers);
    var complete = answers.userName && /^\d{4}-\d\d-\d\d$/.test(answers.dob) && answers.whatsappNumber.replace(/\D/g, '').length >= 7 &&
      Object.keys(ALLOWED).every(function(k) { return ALLOWED[k].includes(answers[k]); });
    if (!complete) return res.status(400).json({ error: 'Quiz not complete.' });

    var ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (tooManyFrom(ip) || await lib.sketchesMadeWithin(100, BUSY_WINDOW_MS)) {
      return res.status(429).json({ error: 'Too many previews right now.' });
    }

    var sketch = await lib.previewSketch(answers);
    var tiny = await sharp(sketch.image).resize(24).jpeg({ quality: 70 }).toBuffer();
    return res.status(200).json({
      blurred: 'data:image/jpeg;base64,' + tiny.toString('base64'),
      sketchToken: offer.sketchToken(sketch.id, lib.seedFor(answers))
    });
  } catch (err) {
    console.error('preview-sketch error:', err.message);
    return res.status(503).json({ error: 'Preview failed.' });
  }
};
