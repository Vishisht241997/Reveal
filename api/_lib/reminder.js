// The reminders for someone who finished the quiz, left an email and did not pay: at most two, a day apart.
// It only says what the payment page already shows for free. notes: the order's notes, payUrl and stopUrl: this customer's own links.
var report = require('./report.js');
var lib = require('./sketch.js');
var signing = require('./sign.js');
var cleanEmail = require('./email.js').cleanEmail;
var createOrder = require('../create-order.js');
var PRICE_RUPEES = createOrder.PRICE_RUPEES;

var SITE = 'https://www.thereveal.store/', SKETCH_SITE = 'https://sketch.thereveal.store/';
// Each order's links open the site it came from
function siteOf(notes) { return report.sketchOnly(notes) ? SKETCH_SITE : SITE; }
var HOUR = 3600, WAIT_S = HOUR, KEEP_S = 7 * 24 * HOUR;
var MAX_PAGES = 100; // of 100 orders
var MAX_EACH_RUN = 10;
// Vishisht asked for the first reminders to go out on the night of 31 December 2026, so that night has no 10 PM stop
var FIRST_NIGHT_ENDS = Date.parse('2027-01-01T00:00:00+05:30');

var TEXT = {
  en: {
    title: function(n) { return n + ', your report is ready. You only have to open it.'; },
    title2: function(n) { return n + ', your report is still waiting for you'; },
    intro: 'You answered our questions on thereveal.store. Your Kundali and 12-month calendar are worked out from those answers.',
    button: function(p) { return 'Pay ₹' + p + ' and open my report'; },
    under: 'The payment opens as soon as you tap. You do not have to fill in the quiz again.',
    inside: 'What is inside your report',
    after: 'After the payment, your sketch and report open right there, and we email them to you too.',
    help: 'Need help? WhatsApp us on +91 92191 61117.',
    why: 'You got this because this address was entered on thereveal.store. ',
    times: 'We send at most two reminders.', last: 'This was our last reminder.', fun: 'For entertainment only.',
    stop: 'Do not email me again',
    sketch: {
      title: function(n) { return n + ', your soulmate sketch is one step away'; },
      title2: function(n) { return n + ', your soulmate sketch is still waiting'; },
      intro: 'You answered our questions on thereveal.store. We draw your sketch from those answers as soon as you pay.',
      button: function(p) { return 'Get my sketch for ₹' + p; },
      after: 'After the payment, your sketch opens right there, and we email it to you too.'
    }
  },
  hi: {
    title: function(n) { return n + ', आपकी रिपोर्ट तैयार है, बस खोलनी बाकी है'; },
    title2: function(n) { return n + ', आपकी रिपोर्ट अब भी आपका इंतज़ार कर रही है'; },
    intro: 'आपने thereveal.store पर हमारे सवालों के जवाब दिए थे। उन्हीं से आपकी कुंडली और 12 महीने का कैलेंडर बना है।',
    button: function(p) { return '₹' + p + ' देकर मेरी रिपोर्ट खोलें'; },
    under: 'बटन दबाते ही पेमेंट खुल जाएगा। फ़ॉर्म दोबारा नहीं भरना है।',
    inside: 'आपकी रिपोर्ट में क्या है',
    after: 'पेमेंट होते ही स्केच और रिपोर्ट वहीं खुल जाएगी, और ईमेल पर भी आएगी।',
    help: 'मदद चाहिए? WhatsApp करें: +91 92191 61117',
    why: 'यह ईमेल इसलिए आई क्योंकि यह पता thereveal.store पर डाला गया था। ',
    times: 'हम ज़्यादा से ज़्यादा दो बार याद दिलाते हैं।', last: 'यह हमारी आखिरी याद थी।', fun: 'केवल मनोरंजन के लिए।',
    stop: 'मुझे दोबारा ईमेल न भेजें',
    sketch: {
      title: function(n) { return n + ', आपके सोलमेट का स्केच बस एक कदम दूर है'; },
      title2: function(n) { return n + ', आपके सोलमेट का स्केच अब भी बाकी है'; },
      intro: 'आपने thereveal.store पर हमारे सवालों के जवाब दिए थे। पेमेंट होते ही उन्हीं जवाबों से आपका स्केच बनेगा।',
      button: function(p) { return '₹' + p + ' में मेरा स्केच पाएँ'; },
      after: 'पेमेंट होते ही स्केच वहीं खुल जाएगा, और ईमेल पर भी आएगा।'
    }
  }
};

function esc(s) {
  return String(s).replace(/[&<>"]/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}

function composeReminder(notes, lang, price, payUrl, stopUrl, second) {
  var alone = report.sketchOnly(notes), w = TEXT[lang === 'hi' ? 'hi' : 'en'], name = String(notes.userName || '').replace(/\s+/g, ' ').trim();
  if (alone) w = Object.assign({}, w, w.sketch);
  var kundali = alone ? null : report.buildReport(notes, lang).kundali, p = report.pageFor(notes, lang), t = p.texts(), cal = alone ? [] : p.getCalendar();
  var many = function(level) { return cal.filter(function(c) { return c.level === level; }).length; };
  var chart = alone ? '' : p.chartList().filter(function(r) { return r[0] === t.lblLagna || r[0] === t.lblMoon; }).map(function(r) { return r[0] + ': ' + r[1]; }).join(', ');
  // An order for the sketch alone has no list of parts
  var rows = alone ? [] : [
    [t.offer3, p.calendarTexts().when + ': ' + t.offerCal(many('best'), many('good'))],
    [t.offer4, t.offerCareer(cal.filter(function(c) { return c.career; }).length)]
  ].concat(p.dashaReading() ? [[t.offerDasha, t.offerDashaText]] : [], [[t.offer1, t.offerSketchText]]);
  var soon = alone ? '' : p.lookFacts().soon, title = (second ? w.title2 : w.title)(name), why = w.why + (second ? w.last : w.times) + ' ' + w.fun, trust = [t.trustPay, t.trustRefund, t.trustOnce(price)];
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
      (rows.length ? '<h2 style="margin:0 0 8px;font-size:18px">' + esc(w.inside) + '</h2>' : '') +
      rows.map(function(r) { return '<div style="padding:10px 0;border-top:1px solid #e4e4df"><b>' + esc(r[0]) + '</b><br><span style="' + small + '">' + esc(r[1]) + '</span></div>'; }).join('') +
      '<p style="margin:0;padding:14px 0 0;border-top:1px solid #e4e4df">' + esc(w.after) + '</p>' +
      '<p style="margin:14px 0 0;' + small + '">' + trust.map(esc).join('<br>') + '</p>' +
      '<p style="margin:26px 0 0;padding-top:16px;border-top:1px solid #e4e4df;font-size:13px;color:#5c616b">' + esc(w.help) + '<br><br>' + esc(why) + '<br><a href="' + esc(stopUrl) + '" style="color:#5c616b">' + esc(w.stop) + '</a></p></div>',
    text: [title, w.intro, w.button(price) + ':\n' + payUrl, w.under, soon, rows.map(function(r) { return r[0] + ': ' + r[1]; }).join('\n'), w.after, trust.join('\n'), w.help, why, w.stop + ': ' + stopUrl].filter(Boolean).join('\n\n')
  };
}


// The email script keeps the list of who got a reminder, who asked for none and who already got a report
async function askScript(payload) {
  var r = await lib.fetchWithTimeout(process.env.EMAIL_SCRIPT_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'follow', body: JSON.stringify(payload)
  }, 100000);
  var data = await r.json();
  // The script from before the reminders answers every such question with an error
  if (!data.ok) throw new Error('email script: ' + data.error);
  return data;
}

async function recentOrders(now) {
  var all = [];
  for (var page = 0; page < MAX_PAGES; page++) {
    var r = await lib.razorpayGet('orders?count=100&skip=' + page * 100 + '&from=' + (now - KEEP_S - 24 * HOUR) + '&to=' + now);
    // Without the whole list we could write to someone who has paid
    if (!r.ok) throw new Error('orders not read');
    all = all.concat(r.data.items);
    if (r.data.items.length < 100) return all;
  }
  throw new Error('too many orders for one run');
}

// The sketch site's own address, or the vercel.app address of its project. The main site has no "sketch" in its address
function onSketchSite(req) { return /sketch/i.test(String((req.headers && req.headers.host) || '')); }

function digits(v) { return String(v || '').replace(/\D/g, ''); }

// The latest unpaid order of everyone with an email who has not paid any order, newest first.
// Someone who made an order within the last hour may still be paying, so they wait.
function whoToRemind(orders, now) {
  var paid = {}, seen = {};
  orders = orders.filter(function(o) { return o.notes && !Array.isArray(o.notes); }).sort(function(a, b) { return b.created_at - a.created_at; });
  var mail = function(o) { return cleanEmail(o.notes.email).toLowerCase(); };
  orders.forEach(function(o) {
    if (o.status !== 'paid') return;
    [mail(o), digits(o.notes.whatsappNumber)].forEach(function(k) { if (k) paid[k] = true; });
  });
  return orders.filter(function(o) {
    var to = mail(o), number = digits(o.notes.whatsappNumber);
    if (!to || o.notes.kind || !o.notes.userName || seen[to]) return false;
    seen[to] = true;
    return !paid[to] && !(number && paid[number]) && now - o.created_at >= WAIT_S && now - o.created_at <= KEEP_S;
  });
}

// Until PR 53 an order was only made when the pay button was tapped, so people who left before that are only in the leads sheet.
var ORDERS_FOR_ALL = Date.parse('2026-12-31T20:15:00+05:30');
async function leadsWithoutOrder(orders, now) {
  var from = (now - KEEP_S) * 1000;
  // An older leads script would write the question into the sheet as a new row
  if (from > ORDERS_FOR_ALL || !await lib.leadsScriptKnows('unpaid-v1')) return [];
  var r = await lib.fetchWithTimeout(process.env.GOOGLE_SHEET_WEBHOOK_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'follow', body: JSON.stringify({ unpaidEmails: true, from: from, to: ORDERS_FOR_ALL })
  }, 40000);
  var data = await r.json(), known = {};
  if (!data.ok) throw new Error('leads script: ' + data.error);
  orders.forEach(function(o) {
    if (!o.notes || Array.isArray(o.notes)) return;
    known[cleanEmail(o.notes.email).toLowerCase()] = true;
    if (o.status === 'paid' && digits(o.notes.whatsappNumber)) known[digits(o.notes.whatsappNumber)] = true;
  });
  return data.people.filter(function(p) { return cleanEmail(p.email) && p.userName && /^\d{4}-\d\d-\d\d$/.test(p.dob) && !known[p.email] && !known[digits(p.whatsappNumber)]; });
}

// Makes the order that the pay button did not, from the row of the leads sheet. The sheet has no language and no position of the birth place.
async function orderForLead(lead) {
  var lang = /[\u0900-\u097f]/.test(lead.userName + lead.birthPlace) || /hindi/i.test(lead.source) ? 'hi' : 'en', p = report.pageFor({}, lang), order = null;
  p.answers = Object.assign({}, lead); delete p.answers.source;
  var city = lead.birthPlace && p.findCity(lead.birthPlace);
  if (city) { p.answers.birthPos = [city.lat, city.lon]; p.answers.birthZone = city.zone || ''; } else if (lead.birthPlace) p.answers.birthZone = '?';
  p.fixChart();
  var answers = Object.assign({}, p.answersToSend());
  await createOrder({ method: 'POST', body: { answers: answers } }, { status: function() { return this; }, json: function(d) { order = d; } });
  if (!order || !order.orderId) throw new Error('no order for a lead');
  answers.extra = String(answers.extra).slice(0, 250);
  return { id: order.orderId, amount: order.amount, notes: answers };
}

// ?job=reminders: the email script calls this every 30 minutes. Anyone may call it, because it only does what is due:
// the script writes each address down before it sends, and it alone decides who is due the first or the second reminder.
async function run(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  // Both sites share one Razorpay account, so the main site reminds the customers of both
  if (onSketchSite(req)) return res.status(200).json({ ok: true, otherSite: true });
  if (!process.env.EMAIL_SCRIPT_URL || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return res.status(503).json({ ok: false });
  var hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  if ((hour < 9 || hour >= 22) && Date.now() >= FIRST_NIGHT_ENDS) return res.status(200).json({ ok: true, night: true });
  try {
    var now = Math.floor(Date.now() / 1000), orders = await recentOrders(now), leads = await leadsWithoutOrder(orders, now);
    var due = whoToRemind(orders, now).concat(leads.map(function(p) { return { lead: p, notes: p }; }));
    if (!due.length) return res.status(200).json({ ok: true });
    var to = function(o) { return cleanEmail(o.notes.email).toLowerCase(); };
    // second: those of them who had the first one a day ago. The script from before the second reminder never lists any.
    var check = await askScript({ reminderCheck: due.map(to) }), open = check.open, second = check.second || [];
    due = due.filter(function(o) { return open.indexOf(to(o)) !== -1; }).slice(0, MAX_EACH_RUN * 2);
    // A payment can be there before its order says so
    var more = open.length > due.length;
    due = due.slice(0, MAX_EACH_RUN).concat(due.slice(MAX_EACH_RUN).filter(function(o) { return !o.lead; }));
    due = (await Promise.all(due.map(function(o) { return o.lead ? orderForLead(o.lead).catch(function(e) { console.error('Reminder:', e.message); return null; }) : o; }))).filter(Boolean);
    var free = await Promise.all(due.map(async function(o) {
      var r = await lib.razorpayGet('orders/' + o.id + '/payments');
      return r.ok && !r.data.items.some(lib.isPaid);
    }));
    var mails = due.filter(function(o, i) { return free[i]; }).map(function(o) {
      var link = o.id + '.' + signing.sign('order|' + o.id), lang = o.notes.lang === 'hi' ? 'hi' : 'en';
      try {
        var mail = composeReminder(o.notes, lang, Math.min(PRICE_RUPEES, o.amount / 100), siteOf(o.notes) + '?pay=' + link, siteOf(o.notes) + 'stop-emails?o=' + link, second.indexOf(to(o)) !== -1);
        return Object.assign(mail, { to: to(o), userName: o.notes.userName, orderId: o.id });
      } catch (e) { console.error('Reminder for ' + o.id + ' not written:', e.message); return null; }
    }).filter(Boolean).slice(0, MAX_EACH_RUN);
    var sent = mails.length ? (await askScript({ reminders: mails })).sent : 0;
    return res.status(200).json({ ok: true, ready: true, sent: sent, more: more });
  } catch (err) {
    console.error('Reminders:', err.message);
    // The script's log shows this answer, so it says which side to look at
    return res.status(502).json({ ok: false, problem: /^email script/.test(err.message) ? 'email script' : 'orders or connection' });
  }
}

// ?job=sample: the reminder of a made-up customer with a real unpaid order, so that the email and its button can be tried.
// The script sends it to its own account. The order has no email, so it never gets a reminder itself.
async function sample(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  var lang = req.query.lang === 'en' ? 'en' : 'hi', order = null;
  var notes = { userName: lang === 'hi' ? 'आरव' : 'Aarav', dob: '1998-08-14', lookingFor: 'Female', rashi: 'Mesh', ageVibe: '25-30', auraVibe: 'Warm & Kind', hairStyle: 'wavy', loveLanguage: 'Deep Talks', firstDate: 'Cozy Cafe', goal: 'Marriage-Minded', lang: lang,
    extra: 'Time: 07:20 | Place: Jaipur | Manglik: No | Status: Single | Wants to know: When', chart: '26.91,75.79,|' + report.pageFor({}, lang).calendarStart() + '|2' };
  await createOrder({ method: 'POST', body: { answers: notes } }, { status: function() { return this; }, json: function(d) { order = d; } });
  if (!order || !order.orderId) return res.status(502).json({ ok: false });
  var link = order.orderId + '.' + order.orderKey;
  return res.status(200).json(Object.assign({ ok: true }, composeReminder(notes, lang, PRICE_RUPEES, SITE + '?pay=' + link, SITE + 'stop-emails?o=' + link)));
}

// ?job=audit: how many people of the last days each rule leaves out. Only counts, sends nothing, and only for who holds the key.
var AUDIT_KEY_SHA256 = 'e3a5754dee4167464271f90c3edfab1377b0f54f4e396e3ee5ba5bb10d8cf2d1';
async function audit(req, res) {
  var key = require('crypto').createHash('sha256').update(String((req.headers && req.headers['x-audit-key']) || '')).digest('hex');
  if (key !== AUDIT_KEY_SHA256) return res.status(404).json({ ok: false });
  try {
    var now = Math.floor(Date.now() / 1000), all = await recentOrders(now), quiz = all.filter(function(o) { return o.notes && o.notes.userName && !o.notes.kind; });
    var mail = function(o) { return cleanEmail(o.notes.email).toLowerCase(); }, unique = function(list) { return list.filter(function(x, i) { return x && list.indexOf(x) === i; }); };
    var leads = await leadsWithoutOrder(all, now), due = whoToRemind(all, now).map(mail).concat(leads.map(function(p) { return p.email; })), check = due.length ? await askScript({ reminderCheck: due }) : { open: [] };
    var days = {};
    quiz.forEach(function(o) {
      var d = new Date((o.created_at + 19800) * 1000).toISOString().slice(0, 10), x = days[d] = days[d] || { orders: 0, paid: 0, withEmail: 0 };
      x.orders++; if (o.status === 'paid') x.paid++; if (mail(o)) x.withEmail++;
    });
    var emails = unique(quiz.map(mail)), paidMails = unique(quiz.filter(function(o) { return o.status === 'paid'; }).map(mail));
    var active = unique(quiz.filter(function(o) { return now - o.created_at < WAIT_S; }).map(mail));
    return res.status(200).json({
      ok: true, days: days, people: unique(quiz.map(function(o) { return digits(o.notes.whatsappNumber); })).length, badEmail: quiz.filter(function(o) { return o.notes.email && !mail(o); }).length,
      emails: emails.length, emailsPaid: paidMails.length, emailsWithinHour: active.filter(function(e) { return paidMails.indexOf(e) === -1; }).length,
      leadsScript: await lib.leadsScriptKnows('unpaid-v1'), leads: leads.length, due: due.length, notYetReminded: check.open.length
    });
  } catch (err) {
    return res.status(502).json({ ok: false, problem: err.message });
  }
}

var STOP = {
  en: { ask: 'Stop reminder emails?', button: 'Yes, do not email me again', done: 'Done. You will get no more reminder emails.', failed: 'That did not work. Please try again in a minute, or WhatsApp us on +91 92191 61117.' },
  hi: { ask: 'याद दिलाने वाली ईमेल बंद करें?', button: 'हाँ, मुझे दोबारा ईमेल न भेजें', done: 'हो गया। अब आपको याद दिलाने वाली ईमेल नहीं आएगी।', failed: 'यह अभी नहीं हो पाया। एक मिनट बाद फिर कोशिश करें, या WhatsApp करें: +91 92191 61117' }
};

// ?job=stop, shown as /stop-emails: a button, because mail apps open links by themselves to check them
async function stop(req, res) {
  var m = /^(order_[A-Za-z0-9]+)\.([0-9a-f]+)$/.exec(String(req.query.o || ''));
  if (!m || !signing.matches('order|' + m[1], m[2])) return res.status(404).send('Not found.');
  var order = await lib.razorpayGet('orders/' + m[1]), notes = (order.ok && order.data.notes) || {}, t = STOP[notes.lang === 'hi' ? 'hi' : 'en'], text = t.ask, form = true;
  if (req.method === 'POST') {
    try {
      if (!cleanEmail(notes.email)) throw new Error('no email');
      await askScript({ reminderStop: cleanEmail(notes.email).toLowerCase() });
      text = t.done; form = false;
    } catch (e) { console.error('Stop reminders:', e.message); text = t.failed; }
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send('<!DOCTYPE html><html lang="' + (t === STOP.hi ? 'hi' : 'en') + '"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Reveal Astro</title>' +
    '<body style="max-width:420px;margin:0 auto;padding:60px 20px;font-family:Arial,sans-serif;color:#16181d;text-align:center"><h1 style="font-size:24px;line-height:1.35">' + text + '</h1>' +
    (form ? '<form method="post"><button style="width:100%;padding:16px;border:0;border-radius:28px;background:#1450c4;color:#fff;font-size:17px;font-weight:700">' + t.button + '</button></form>' : '') + '</body></html>');
}

module.exports = { composeReminder: composeReminder, whoToRemind: whoToRemind, run: run, sample: sample, audit: audit, stop: stop };
