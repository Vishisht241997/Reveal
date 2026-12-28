// The price, the 10 minute offer, and signed tokens that let the browser carry
// facts it must not be able to change. Nothing is stored on the server.
var crypto = require('crypto');

var OFFER_RUPEES = 21;
// Price once a visitor's 10 minutes are over. While it equals OFFER_RUPEES no timer is shown.
var REGULAR_RUPEES = 21;
var OFFER_MS = 10 * 60 * 1000;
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
  return { token: endsAt + '.' + sign('offer|' + endsAt), msLeft: OFFER_MS, offerPrice: module.exports.OFFER_RUPEES, regularPrice: module.exports.REGULAR_RUPEES };
}
function priceFor(token) {
  var p = String(token || '').split('.');
  var live = matches('offer|' + p[0], p[1]) && Date.now() < Number(p[0]) + GRACE_MS;
  return live ? module.exports.OFFER_RUPEES : module.exports.REGULAR_RUPEES;
}

// Ties a sketch made before payment to the quiz answers it was made from
function sketchToken(id, seed) { return id + '.' + sign('sketch|' + id + '|' + seed); }
function sketchIdFrom(token, seed) {
  var p = String(token || '').split('.');
  return /^[a-z0-9]{10,40}$/i.test(p[0]) && matches('sketch|' + p[0] + '|' + seed, p[1]) ? p[0] : '';
}

module.exports = {
  OFFER_RUPEES: OFFER_RUPEES,
  REGULAR_RUPEES: REGULAR_RUPEES,
  newOffer: newOffer,
  priceFor: priceFor,
  sketchToken: sketchToken,
  sketchIdFrom: sketchIdFrom
};
