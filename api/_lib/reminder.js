// The one reminder for someone who finished the quiz, left an email and did not pay.
// It only says what the payment page already shows for free. notes: the order's notes, payUrl and stopUrl: this customer's own links.
var report = require('./report.js');

var TEXT = {
  en: {
    title: function(n) { return n + ', your report is ready. You only have to open it.'; },
    intro: 'You answered our questions on thereveal.store. Your Kundali and 12-month calendar are worked out from those answers.',
    button: function(p) { return 'Pay ₹' + p + ' and open my report'; },
    under: 'The payment opens as soon as you tap. You do not have to fill in the quiz again.',
    inside: 'What is inside your report',
    after: 'After the payment, your sketch and report open right there, and we email them to you too.',
    help: 'Need help? WhatsApp us on +91 92191 61117.',
    why: 'You got this because this address was entered on thereveal.store. We send this reminder only once. For entertainment only.',
    stop: 'Do not email me again'
  },
  hi: {
    title: function(n) { return n + ', आपकी रिपोर्ट तैयार है, बस खोलनी बाकी है'; },
    intro: 'आपने thereveal.store पर हमारे सवालों के जवाब दिए थे। उन्हीं से आपकी कुंडली और 12 महीने का कैलेंडर बना है।',
    button: function(p) { return '₹' + p + ' देकर मेरी रिपोर्ट खोलें'; },
    under: 'बटन दबाते ही पेमेंट खुल जाएगा। फ़ॉर्म दोबारा नहीं भरना है।',
    inside: 'आपकी रिपोर्ट में क्या है',
    after: 'पेमेंट होते ही स्केच और रिपोर्ट वहीं खुल जाएगी, और ईमेल पर भी आएगी।',
    help: 'मदद चाहिए? WhatsApp करें: +91 92191 61117',
    why: 'यह ईमेल इसलिए आई क्योंकि यह पता thereveal.store पर डाला गया था। यह याद हम सिर्फ़ एक बार दिलाते हैं। केवल मनोरंजन के लिए।',
    stop: 'मुझे दोबारा ईमेल न भेजें'
  }
};

function esc(s) {
  return String(s).replace(/[&<>"]/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}

function composeReminder(notes, lang, price, payUrl, stopUrl) {
  var w = TEXT[lang === 'hi' ? 'hi' : 'en'], name = String(notes.userName || '').replace(/\s+/g, ' ').trim();
  var kundali = report.buildReport(notes, lang).kundali, p = report.pageFor(notes, lang), t = p.texts(), cal = p.getCalendar();
  var many = function(level) { return cal.filter(function(c) { return c.level === level; }).length; };
  var chart = p.chartList().filter(function(r) { return r[0] === t.lblLagna || r[0] === t.lblMoon; }).map(function(r) { return r[0] + ': ' + r[1]; }).join(', ');
  var rows = [
    [t.offer3, p.calendarTexts().when + ': ' + t.offerCal(many('best'), many('good'))],
    [t.offer4, t.offerCareer(cal.filter(function(c) { return c.career; }).length)]
  ].concat(p.dashaReading() ? [[t.offerDasha, t.offerDashaText]] : [], [[t.offer1, t.offerSketchText]]);
  var soon = p.lookFacts().soon, title = w.title(name), trust = [t.trustPay, t.trustRefund, t.trustOnce(price)];
  var small = 'font-size:14px;color:#5c616b';

  return {
    subject: title,
    html: '<div style="max-width:520px;margin:0 auto;padding:20px;font-family:Arial,sans-serif;font-size:16px;line-height:1.55;color:#16181d">' +
      '<p style="margin:0 0 18px;font-size:18px;font-weight:700">Reveal <span style="color:#1450c4">Astro</span></p>' +
      '<h1 style="margin:0 0 10px;font-size:25px;line-height:1.3">' + esc(title) + '</h1><p style="margin:0 0 20px">' + esc(w.intro) + '</p>' +
      '<a href="' + esc(payUrl) + '" style="display:block;padding:16px 20px;border-radius:28px;background:#1450c4;color:#ffffff;font-size:17px;font-weight:700;text-align:center;text-decoration:none">' + esc(w.button(price)) + '</a>' +
      '<p style="margin:10px 0 24px;text-align:center;' + small + '">' + esc(w.under) + '</p>' +
      (kundali ? '<h2 style="margin:0 0 4px;font-size:18px">' + esc(t.offer2) + '</h2><p style="margin:0 0 12px;' + small + '">' + esc(chart) + '</p>' +
        '<img src="' + esc(kundali.picture) + '" alt="' + esc(t.offer2) + '" width="260" style="display:block;width:100%;max-width:260px;height:auto;margin:0 auto 20px">' : '') +
      (soon ? '<p style="margin:0 0 20px;padding:12px 16px;border-radius:12px;background:#eef3fd;color:#0f3f9e;font-weight:600">' + esc(soon) + '</p>' : '') +
      '<h2 style="margin:0 0 8px;font-size:18px">' + esc(w.inside) + '</h2>' +
      rows.map(function(r) { return '<div style="padding:10px 0;border-top:1px solid #e4e4df"><b>' + esc(r[0]) + '</b><br><span style="' + small + '">' + esc(r[1]) + '</span></div>'; }).join('') +
      '<p style="margin:0;padding:14px 0 0;border-top:1px solid #e4e4df">' + esc(w.after) + '</p>' +
      '<p style="margin:14px 0 0;' + small + '">' + trust.map(esc).join('<br>') + '</p>' +
      '<p style="margin:26px 0 0;padding-top:16px;border-top:1px solid #e4e4df;font-size:13px;color:#5c616b">' + esc(w.help) + '<br><br>' + esc(w.why) + '<br><a href="' + esc(stopUrl) + '" style="color:#5c616b">' + esc(w.stop) + '</a></p></div>',
    text: [title, w.intro, w.button(price) + ':\n' + payUrl, w.under, soon, rows.map(function(r) { return r[0] + ': ' + r[1]; }).join('\n'), w.after, trust.join('\n'), w.help, w.why, w.stop + ': ' + stopUrl].filter(Boolean).join('\n\n')
  };
}

module.exports = { composeReminder: composeReminder };
