import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import lib from './_lib/sketch.js';
import mailer from './_lib/email.js';
import self from './_lib/self.js';
import report from './_lib/report.js';

// Time given to the customer's own page to finish first. A normal sketch takes 3-6 seconds.
var FRONTEND_HEAD_START_MS = 20000;

// The customer's own sketch needs their photo, so only their page can make it. Here the payment is only recorded.
async function recordSelfPayment(paymentId, payment) {
  var order = await self.loadSelfOrder(paymentId);
  await self.recordPaid(order.notes || { whatsappNumber: payment.contact }, paymentId);
}

// Backup for when the customer's page did not deliver: they closed it, or the sketch failed there.
async function processWebhookPayment(paymentId, rawNotes, payment) {
  var LINK_SHEET_URL = process.env.SKETCH_LINK_SHEET_URL;

  if (rawNotes && rawNotes.kind === 'self') return recordSelfPayment(paymentId, payment);

  await lib.sleep(FRONTEND_HEAD_START_MS);

  // The quiz answers are in the order's notes
  var notes = (rawNotes && !Array.isArray(rawNotes)) ? Object.assign({}, rawNotes) : {};
  var orderKnown = true;
  if (payment.order_id) {
    var orderRes = await lib.razorpayGet('orders/' + encodeURIComponent(payment.order_id));
    orderKnown = orderRes.ok;
    if (orderRes.ok && orderRes.data.notes && !Array.isArray(orderRes.data.notes)) {
      notes = Object.assign({}, orderRes.data.notes, notes);
    }
  }
  if (notes.kind === 'self') return recordSelfPayment(paymentId, payment);

  // No sketch was bought. The sheet and the email script each count a payment once, so nothing happens twice if the page was first.
  if (report.kundaliOnly(notes)) {
    if (!notes.whatsappNumber) notes.whatsappNumber = payment.contact || '';
    await Promise.all([
      lib.markLeadPaid(notes, paymentId, 20000),
      mailer.sendSketchEmail({ to: notes.email, answers: notes, lang: notes.lang, paymentId: paymentId, auto: true })
    ]);
    return;
  }

  // The new sheet answers claimed:false once a sketch for this payment has been saved
  if (LINK_SHEET_URL) {
    try {
      var claimRes = await fetch(LINK_SHEET_URL + '?claimPaymentId=' + encodeURIComponent(paymentId), {
        redirect: 'follow'
      });
      var claimData = await claimRes.json();
      if (claimData && claimData.claimed === false) return;
    } catch (e) {}
  }

  var answers = {
    userName: notes.userName || 'Customer',
    dob: notes.dob || '',
    lookingFor: notes.lookingFor || 'Female',
    rashi: notes.rashi || '',
    ageVibe: notes.ageVibe || '25-30',
    auraVibe: notes.auraVibe || 'Warm & Kind',
    hairStyle: notes.hairStyle || 'wavy',
    loveLanguage: notes.loveLanguage || '',
    firstDate: notes.firstDate || '',
    goal: notes.goal || '',
    whatsappNumber: notes.whatsappNumber || payment.contact || '',
    extra: notes.extra || '',
    chart: notes.chart || '',
    email: notes.email || '',
    lang: notes.lang || 'en'
  };

  var leadSaved = lib.markLeadPaid(answers, paymentId, 20000);

  var base64 = '';
  try {
    // Without the order we would draw a sketch from the wrong answers
    if (!orderKnown) throw new Error('order could not be read');
    base64 = await lib.generateSketch(answers);
  } catch (e) {
    console.error('Webhook sketch failed for ' + paymentId + ':', e.message);
  }

  if (base64) {
    await Promise.all([
      lib.saveSketchRow(answers, paymentId, base64, 30000),
      mailer.sendSketchEmail({ to: answers.email, answers: answers, lang: answers.lang, paymentId: paymentId, base64: base64, auto: true })
    ]);
  } else {
    // Last resort: a visible row, so this paid customer can be helped by hand
    await lib.saveSketchRow({
      userName: 'SKETCH PENDING - ' + answers.userName + ' (' + paymentId + ')',
      whatsappNumber: answers.whatsappNumber
    }, paymentId, '', 30000);
  }
  await leadSaved;
}

export async function POST(request) {
  // Both sites share one Razorpay account, which tells every webhook about every payment. Only the main site acts on them.
  if (/sketch/i.test(request.headers.get('host') || '')) return Response.json({ ok: true, ignored: true });

  var webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return Response.json({ error: 'RAZORPAY_WEBHOOK_SECRET missing' }, { status: 500 });
  }

  try {
    var rawBody = await request.text();
    var signature = request.headers.get('x-razorpay-signature') || '';
    var expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');

    if (!signature || expected !== signature) {
      return Response.json({ error: 'Invalid signature' }, { status: 400 });
    }

    var event = JSON.parse(rawBody);
    if (event.event !== 'payment.captured') {
      return Response.json({ ok: true, ignored: true });
    }

    var payment = event.payload && event.payload.payment && event.payload.payment.entity;
    if (!payment || !payment.id) {
      return Response.json({ ok: true });
    }

    waitUntil(processWebhookPayment(payment.id, payment.notes || {}, payment).catch(function(err) {
      console.error('Webhook background error:', err);
    }));
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
