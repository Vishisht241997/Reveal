var offer = require('./_lib/offer.js');

// Starts a visitor's 10 minute offer
module.exports = function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.RAZORPAY_KEY_SECRET) return res.status(500).json({ error: 'Server configuration missing.' });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(offer.newOffer());
};
