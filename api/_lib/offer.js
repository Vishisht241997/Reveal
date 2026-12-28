// The price and the 24 hour offer. The browser keeps the end time in a signed token
// that it cannot change, so nothing is stored on the server.
var crypto = require('crypto');

// index.html shows this price while /api/offer is loading
var OFFER_RUPEES = 49;
// Price once a visitor's 24 hours are over
var REGULAR_RUPEES = 999;
var OFFER_MS = 24 * 60 * 60 * 1000;
// Someone who taps Pay in the last seconds still gets the offer price
var GRACE_MS = 60 * 1000;

function sign(text) {
  return crypto.createHmac('sha256', String(process.env.RAZORPAY_KEY_SECRET)).update('reveal|' + text).digest('hex');
}
function matches(text, signature) {
  var a = Buffer.from(sign(text)), b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function newOffer() {
  var endsAt = Date.now() + OFFER_MS;
  return { token: endsAt + '.' + sign('offer|' + endsAt), msLeft: OFFER_MS, offerPrice: OFFER_RUPEES, regularPrice: REGULAR_RUPEES };
}
function priceFor(token) {
  var p = String(token || '').split('.');
  var live = matches('offer|' + p[0], p[1]) && Date.now() < Number(p[0]) + GRACE_MS;
  return live ? OFFER_RUPEES : REGULAR_RUPEES;
}

module.exports = { newOffer: newOffer, priceFor: priceFor };
