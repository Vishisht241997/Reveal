// The price and the 15 minute offer. The browser keeps the end time and price in a signed
// token that it cannot change, so nothing is stored on the server.
var crypto = require('crypto');

// index.html shows this price while /api/offer is loading
var OFFER_RUPEES = 21;
// Price once a visitor's 15 minutes are over
var REGULAR_RUPEES = 999;
var OFFER_MS = 15 * 60 * 1000;
// For a tap in the last second on a slow network. The page stops sending the token once its timer is at zero.
var GRACE_MS = 10 * 1000;

function sign(text) {
  return crypto.createHmac('sha256', String(process.env.RAZORPAY_KEY_SECRET)).update('reveal|' + text).digest('hex');
}
function matches(text, signature) {
  var a = Buffer.from(sign(text)), b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function newOffer() {
  var endsAt = Date.now() + OFFER_MS;
  return { token: endsAt + '.' + sign('offer|' + endsAt + '|' + OFFER_RUPEES) + '.' + OFFER_RUPEES, msLeft: OFFER_MS, offerPrice: OFFER_RUPEES, regularPrice: REGULAR_RUPEES };
}
function priceFor(token) {
  var p = String(token || '').split('.');
  if (!(Date.now() < Number(p[0]) + GRACE_MS)) return REGULAR_RUPEES;
  // The price is in the token, so an open page keeps the price it shows when OFFER_RUPEES changes
  if (matches('offer|' + p[0] + '|' + p[2], p[1])) return Number(p[2]);
  // Tokens from before the price was in them were all for 49 rupees
  if (p.length === 2 && matches('offer|' + p[0], p[1])) return 49;
  return REGULAR_RUPEES;
}

module.exports = { newOffer: newOffer, priceFor: priceFor };
