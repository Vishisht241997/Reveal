// Signs small texts for the browser to keep. It can send them back later but not change or invent them.
var crypto = require('crypto');

function sign(text) {
  return crypto.createHmac('sha256', String(process.env.RAZORPAY_KEY_SECRET)).update('reveal|' + text).digest('hex');
}
function matches(text, signature) {
  var a = Buffer.from(sign(text)), b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { sign: sign, matches: matches };
