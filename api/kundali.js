// GET /kundali.png?k=<chart>&lang=hi: the Kundali drawing as a PNG for the email, as mail apps show no SVG.
// Emails already sent keep asking for it, so the address and what k means must stay as they are.
var path = require('path');
var report = require('./_lib/report.js');
var Resvg = require('@resvg/resvg-js').Resvg;

var FONTS = path.join(__dirname, '..', 'fonts');
var STYLE = '<style>text{text-anchor:middle;fill:#16181d}.k-line{fill:none;stroke:#16181d;stroke-width:1.2}.k-seventh{fill:#dbe6fc}' +
  '.k-planet{font-family:"Kundali Latin","Kundali Devanagari";font-size:16px;word-spacing:2.5px}.k-sign{font-family:"Kundali Latin";font-size:11.5px;fill:#5c616b}</style>';

function draw(k, lang) {
  var svg = report.pageFor({}, lang).kundaliSvg(k);
  // The site's stylesheet is not here. The drawing also has no dominant-baseline, so each text moves down by hand.
  svg = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/viewBox="[^"]*"/, 'viewBox="-4 -4 308 308"')
    .replace('>', '>' + STYLE + '<path d="M-4-4H304V304H-4Z" fill="#fff"/>')
    .replace(/<text /g, '<text dy="' + (lang === 'hi' ? 5 : 5.5) + '" ').replace(/(<text )dy="[^"]*"( class="k-sign")/g, '$1dy="4"$2');
  return new Resvg(svg, {
    fitTo: { mode: 'width', value: 640 },
    font: { loadSystemFonts: false, fontFiles: ['kundali-latin.ttf', 'kundali-devanagari.ttf'].map(function(f) { return path.join(FONTS, f); }), defaultFontFamily: 'Kundali Latin' }
  }).render().asPng();
}

// The same picture for one customer's answers, as base64. '' without a birth date.
function pictureFor(answers, lang) {
  var k = report.pageFor(answers, lang).getKundali();
  return k ? Buffer.from(draw(k, lang)).toString('base64') : '';
}

module.exports = function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
  var k = report.readKundaliCode(req.query.k);
  if (!k) return res.status(400).end();
  try {
    var png = draw(k, req.query.lang === 'hi' ? 'hi' : 'en');
    res.setHeader('Content-Type', 'image/png');
    // The same address always gives the same picture
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    return res.status(200).send(png);
  } catch (err) {
    console.error('Kundali picture error:', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).end();
  }
};
module.exports.pictureFor = pictureFor;
