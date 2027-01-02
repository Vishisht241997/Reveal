// Emails a paid report, and the sketch if the order bought one. A small Google Apps Script, made in the account the emails
// come from, does the sending and keeps a record in a sheet. Its web app address is in EMAIL_SCRIPT_URL; without it the site asks for no email.
var report = require('./report.js');

var TEXT = {
  en: {
    subject: function(n) { return n + ', your soulmate sketch is here'; },
    hello: function(n) { return n + ', meet your soulmate'; },
    sketchIntro: 'Here is your sketch. It is also attached, so you can save it.',
    intro: 'Here is your sketch, with your report below it. The sketch is also attached, so you can save it.',
    reportSubject: function(n) { return n + ', your Kundali and report are here'; },
    reportIntro: 'Here is your Kundali, and below it your 12-month calendar and your full report. Keep this email, so you can read it again at any time.',
    help: 'Need help? WhatsApp us on +91 92191 61117. Your payment ID:',
    why: function(site) { return 'You got this email because this address was entered on ' + site + '. For entertainment only.'; },
    pairSubject: function(n) { return n + ', here you are together'; },
    pairMarried: 'Here you are with your soulmate, in one frame. The picture is also attached, so you can save it.',
    pairIntro: 'Here you are with your future soulmate, in one frame. The picture is also attached, so you can save it.'
  },
  hi: {
    subject: function(n) { return n + ', आपका सोलमेट स्केच आ गया है'; },
    hello: function(n) { return n + ', मिलिए अपने सोलमेट से'; },
    sketchIntro: 'यह रहा आपका स्केच। यह साथ में अटैच भी है, ताकि आप इसे सेव कर सकें।',
    intro: 'यह रहा आपका स्केच, और उसके नीचे आपकी रिपोर्ट। स्केच साथ में अटैच भी है, ताकि आप उसे सेव कर सकें।',
    reportSubject: function(n) { return n + ', आपकी कुंडली और रिपोर्ट आ गई है'; },
    reportIntro: 'यह रही आपकी कुंडली, और उसके नीचे 12 महीने का कैलेंडर और आपकी पूरी रिपोर्ट। यह ईमेल संभाल कर रखें, ताकि आप इसे कभी भी दोबारा पढ़ सकें।',
    help: 'मदद चाहिए? WhatsApp करें: +91 92191 61117। आपकी पेमेंट ID:',
    why: function(site) { return 'यह ईमेल इसलिए आया क्योंकि यह पता ' + site + ' पर डाला गया था। केवल मनोरंजन के लिए।'; },
    pairSubject: function(n) { return n + ', यह रही आप दोनों की तस्वीर'; },
    pairMarried: 'यह रहे आप और आपके सोलमेट, एक ही फ्रेम में। तस्वीर साथ में अटैच भी है, ताकि आप उसे सेव कर सकें।',
    pairIntro: 'यह रहे आप और आपके फ्यूचर सोलमेट, एक ही फ्रेम में। तस्वीर साथ में अटैच भी है, ताकि आप उसे सेव कर सकें।'
  }
};

function isReady() { return !!process.env.EMAIL_SCRIPT_URL; }

// Does the script really answer? A wrong address or a deployment that is not open to "Anyone" does not.
var RECHECK_MS = 60 * 1000;
var checkedAt = 0;
var working = null;
var followups = false; // does the script know the second reminder?
var withoutPicture = false; // does it send a report without a picture attached?
function checkScript() {
  if (!isReady()) return Promise.resolve('no-url');
  if (working && Date.now() - checkedAt < RECHECK_MS) return working;
  checkedAt = Date.now();
  working = fetch(process.env.EMAIL_SCRIPT_URL, { redirect: 'follow', signal: AbortSignal.timeout(15000) }).then(async function(r) {
    var text = await r.text();
    followups = text.indexOf('reminders-v2') !== -1;
    withoutPicture = text.indexOf('report-v1') !== -1;
    return text.indexOf('Reveal Email Sender Active') !== -1 ? 'ok' : 'wrong-answer';
  }).catch(function() { return 'no-answer'; });
  return working;
}

// One plain address, or '' if it is not one
function cleanEmail(value) {
  var v = String(value || '').trim();
  // Gmail allows only letters, digits and dots before the @, at least 6 of them. Same rule in index.html
  if (/@gmail\.com$/i.test(v) && !/^[a-z0-9.]{6,}(\+[^@]*)?@/i.test(v)) return '';
  return v.length <= 100 && /^[^\s@<>"',;:()\\]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(v) ? v : '';
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}

function calendarHtml(c) {
  var tag = { best: '#1450c4;color:#ffffff', good: '#eef3fd;color:#0f3f9e' };
  return '<h2 style="margin:26px 0 6px;font-size:18px">' + esc(c.title) + '</h2><p style="margin:0 0 12px;font-size:14px;color:#5c616b">' + esc(c.when) + '</p>' + c.months.map(function(m) {
    return '<div style="padding:12px 0;border-top:1px solid #e4e4df"><b>' + esc(m.name) + '</b> <span style="padding:2px 9px;border-radius:12px;font-size:13px;font-weight:600;background:' + (tag[m.level] || '#eeeeeb;color:#5c616b') + '">' + esc(m.tag) + '</span>' +
      '<p style="margin:6px 0 0">' + esc(m.tip) + '</p><p style="margin:4px 0 0;font-size:14px;color:#5c616b">' + esc(m.why) + '</p>' + (m.guru ? '<p style="margin:4px 0 0;font-size:14px;color:#1c6b45">' + esc(m.guru) + '</p>' : '') + '</div>';
  }).join('') + '<p style="margin:0;padding-top:12px;border-top:1px solid #e4e4df;font-size:14px;color:#5c616b">' + esc(c.how) + '</p>';
}
function calendarText(c) {
  return [c.title, c.when].concat(c.months.map(function(m) { return '\n' + m.name + ' (' + m.tag + ')\n' + m.tip + '\n' + m.why + (m.guru ? '\n' + m.guru : ''); }), ['\n' + c.how]).join('\n');
}

// pair: the frame with the customer and the soulmate, which comes without the report. So does an order that bought only the sketch.
// The sketch site's orders are emailed from here too, under that site's own name
function brandOf(answers) { return report.sketchOnly(answers) ? 'Sketch' : 'Kundali'; }
function compose(answers, lang, paymentId, pair) {
  var t = TEXT[lang], name = String(answers.userName || '').replace(/\s+/g, ' ').trim();
  var rep = { rows: [], parts: [] }, alone = !pair && report.sketchOnly(answers), plain = !pair && report.kundaliOnly(answers);
  var brand = brandOf(answers), why = t.why(brand === 'Sketch' ? 'Reveal Sketch' : 'thereveal.store');
  // The sketch is worth sending even without the report
  if (!pair && !alone) try { rep = report.buildReport(answers, lang); } catch (e) { if (plain) throw e; console.error('Email report error:', e.message); }

  var table = function(list) { return '<table style="width:100%;border-collapse:collapse;font-size:15px">' + list.map(function(r) {
    return '<tr><td style="padding:9px 12px 9px 0;border-top:1px solid #e4e4df;color:#5c616b;vertical-align:top">' + esc(r[0]) + '</td><td style="padding:9px 0;border-top:1px solid #e4e4df;font-weight:600">' + esc(r[1]) + '</td></tr>';
  }).join('') + '</table>'; };
  var k = rep.kundali, kundali = k ? '<h2 style="margin:26px 0 10px;font-size:18px">' + esc(k.title) + '</h2>' +
    '<img src="' + esc(k.picture) + '" alt="' + esc(k.title) + '" width="320" style="display:block;width:100%;max-width:320px;height:auto;margin:0 auto 12px">' +
    '<p style="margin:0 0 14px;font-size:14px;color:#5c616b">' + esc(k.key) + '</p>' + table(k.rows) +
    '<p style="margin:0;padding-top:12px;border-top:1px solid #e4e4df">' + esc(k.seventh) + '</p><p style="margin:4px 0 0;font-size:14px;color:#5c616b">' + esc(k.how) + '</p>' : '';
  var parts = rep.parts.map(function(p) {
    return p === null ? calendarHtml(rep.calendar) : '<h2 style="margin:26px 0 6px;font-size:18px">' + esc(p[0]) + '</h2><p style="margin:0">' + esc(p[1]) + '</p>';
  }).join('');
  var hello = pair ? t.pairSubject(name) : rep.hello || t.hello(name), intro = pair ? (answers.married ? t.pairMarried : t.pairIntro) : alone ? t.sketchIntro : plain ? t.reportIntro : t.intro;
  return {
    subject: pair ? hello : plain ? t.reportSubject(name) : t.subject(name),
    html: '<div style="max-width:520px;margin:0 auto;padding:20px;font-family:Arial,sans-serif;font-size:16px;line-height:1.55;color:#16181d">' +
      '<p style="margin:0 0 18px;font-size:18px;font-weight:700">Reveal <span style="color:#1450c4">' + brand + '</span></p>' +
      '<h1 style="margin:0 0 8px;font-size:25px;line-height:1.25">' + esc(hello) + '</h1><p style="margin:0 0 20px">' + intro + '</p>' +
      (plain ? '' : '<img src="cid:sketch" alt="" width="320" style="display:block;width:100%;max-width:320px;margin:0 auto 24px;border-radius:12px">') +
      (plain ? kundali + '<div style="height:24px"></div>' + table(rep.rows) : table(rep.rows) + kundali) + parts +
      '<p style="margin:30px 0 0;padding-top:16px;border-top:1px solid #e4e4df;font-size:13px;color:#5c616b">' + t.help + ' ' + esc(paymentId) + '<br><br>' + why + '</p></div>',
    text: [hello, intro].concat(rep.rows.map(function(r) { return r[0] + ': ' + r[1]; }), k ? [k.title + '\n' + k.rows.map(function(r) { return r[0] + ': ' + r[1]; }).join('\n') + '\n' + k.seventh + '\n' + k.how] : [], rep.parts.map(function(p) { return p === null ? calendarText(rep.calendar) : p[0] + '\n' + p[1]; }), [t.help + ' ' + paymentId, why]).join('\n\n')
  };
}

// auto: sent by itself after the payment. The script sends that one only once for each payment,
// so the page and the webhook can both ask. Never throws; returns whether the email went out.
// Without base64 it is a report without a sketch. The script from before these wants a picture with every email, so it gets the Kundali.
async function sendSketchEmail(opts) {
  var to = cleanEmail(opts.to);
  if (!to || !isReady()) return false;
  try {
    var mail = compose(opts.answers, opts.lang === 'hi' ? 'hi' : 'en', opts.paymentId, opts.pair);
    var picture = opts.base64;
    if (!picture) {
      await checkScript();
      if (!withoutPicture) picture = require('../kundali.js').pictureFor(opts.answers, opts.lang === 'hi' ? 'hi' : 'en');
    }
    var r = await fetch(process.env.EMAIL_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(40000),
      // The script also writes each email into a sheet, with the name and number
      body: JSON.stringify({ to: to, userName: opts.answers.userName || '', whatsappNumber: opts.answers.whatsappNumber || '', brand: 'Reveal ' + brandOf(opts.answers), subject: mail.subject, html: mail.html, text: mail.text, imageBase64: picture || '', report: !opts.base64, paymentId: opts.paymentId, auto: !!opts.auto })
    });
    var data = await r.json();
    if (!data.ok) throw new Error(data.error || 'not sent');
    return true;
  } catch (e) {
    console.error('Email for ' + opts.paymentId + ' not sent:', e.message);
    return false;
  }
}

module.exports = { compose: compose, isReady: isReady, checkScript: checkScript, hasFollowups: function() { return followups; }, cleanEmail: cleanEmail, sendSketchEmail: sendSketchEmail };
