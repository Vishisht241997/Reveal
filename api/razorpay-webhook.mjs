import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';

function hashToSeed(str) {
  var hash = 2166136261;
  for (var i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 2147483646 + 1;
}

async function processWebhookPayment(paymentId, rawNotes, payment) {
  var LINK_SHEET_URL = process.env.SKETCH_LINK_SHEET_URL;
  var SHEET_URL = process.env.GOOGLE_SHEET_WEBHOOK_URL;
  var REPLICATE_API_TOKEN = process.env.REPLICATE_API_TOKEN;
  var RZP_KEY = process.env.RAZORPAY_KEY_ID;
  var RZP_SECRET = process.env.RAZORPAY_KEY_SECRET;

  try {
    // 5 second wait taaki agar user site par hi hai toh frontend pehle claim kar le
    await new Promise(function(r) { setTimeout(r, 5000); });

    // Atomic Duplicate Claim Check
    if (LINK_SHEET_URL && paymentId) {
      try {
        var claimRes = await fetch(LINK_SHEET_URL + '?claimPaymentId=' + encodeURIComponent(paymentId), {
          redirect: 'follow'
        });
        var claimData = await claimRes.json();
        if (claimData && claimData.claimed === false) {
          return; // Frontend ne pehle hi process kar liya — stop!
        }
      } catch (e) {}
    }

    // Order API se asli quiz notes (Divanshi, DOB, Rashi, WhatsApp) nikalna
    var notes = (rawNotes && !Array.isArray(rawNotes)) ? Object.assign({}, rawNotes) : {};
    if (payment.order_id && RZP_KEY && RZP_SECRET) {
      try {
        var auth = Buffer.from(RZP_KEY + ':' + RZP_SECRET).toString('base64');
        var ordRes = await fetch('https://api.razorpay.com/v1/orders/' + encodeURIComponent(payment.order_id), {
          headers: { Authorization: 'Basic ' + auth }
        });
        if (ordRes.ok) {
          var ordData = await ordRes.json();
          if (ordData && ordData.notes && !Array.isArray(ordData.notes)) {
            notes = Object.assign({}, ordData.notes, notes);
          }
        }
      } catch (e) {}
    }

    if (!REPLICATE_API_TOKEN) return;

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
      whatsappNumber: notes.whatsappNumber || payment.contact || ''
    };

    var seedKey = [
      String(answers.userName || '').trim().toLowerCase(),
      answers.dob, answers.lookingFor, answers.rashi,
      answers.ageVibe, answers.auraVibe, answers.hairStyle,
      answers.loveLanguage, answers.firstDate, answers.goal
    ].join('|');
    var deterministicSeed = hashToSeed(seedKey);

    var genderWord = answers.lookingFor === 'Female' ? 'Indian woman' : 'Indian man';
    var ageMap = { '18-24': 'early 20s', '25-30': 'late 20s', '31-36': 'early 30s', '36+': 'late 30s' };
    var hairMap = {
      wavy: 'soft natural wavy hair',
      classic: 'neat classic styled hair',
      curly: 'soft curly artistic hair',
      simple: 'simple natural hair'
    };
    var vibeText = answers.auraVibe || 'warm kind smile and expressive gentle eyes';
    var traditionalHint = vibeText.indexOf('Traditional') !== -1
      ? (answers.lookingFor === 'Female' ? ', wearing subtle traditional jhumka earrings and tiny bindi' : ', wearing subtle classic Indian kurta collar')
      : '';

    var prompt = 'Authentic hand-drawn graphite and charcoal pencil sketch portrait of an attractive ' +
      genderWord + ' in ' + (ageMap[answers.ageVibe] || 'mid 20s') + ', ' +
      (hairMap[answers.hairStyle] || 'natural dark hair') + ', ' + vibeText + traditionalHint +
      ', realistic soulful eyes, soft pencil shading and fine cross-hatching on textured warm cream sketch paper, centered head and shoulders portrait, monochrome charcoal sketch art style, clean composition, no text, no watermark';

    var replicateRes = await fetch('https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + REPLICATE_API_TOKEN,
        'Content-Type': 'application/json',
        'Prefer': 'wait=50'
      },
      body: JSON.stringify({
        input: {
          prompt: prompt,
          seed: deterministicSeed,
          go_fast: true,
          num_outputs: 1,
          aspect_ratio: '3:4',
          output_format: 'jpg',
          output_quality: 85,
          num_inference_steps: 4
        }
      })
    });

    var prediction = await replicateRes.json();
    if (!replicateRes.ok) return;

    var tries = 0;
    while (prediction.status !== 'succeeded' && prediction.status !== 'failed' && prediction.urls && prediction.urls.get && tries < 8) {
      await new Promise(function(r) { setTimeout(r, 1500); });
      var pollRes = await fetch(prediction.urls.get, {
        headers: { Authorization: 'Bearer ' + REPLICATE_API_TOKEN }
      });
      prediction = await pollRes.json();
      tries++;
    }

    var imageUrl = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
    if (!imageUrl) return;

    var imgFetch = await fetch(imageUrl);
    var base64 = Buffer.from(await imgFetch.arrayBuffer()).toString('base64');

    if (LINK_SHEET_URL) {
      await fetch(LINK_SHEET_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        body: JSON.stringify({
          userName: answers.userName,
          whatsappNumber: answers.whatsappNumber,
          imageBase64: base64,
          paymentId: paymentId
        })
      });
    }

    // Purani Sheet mein nayi row nahi banayega — sirf existing row ko "Paid • Sketch Unlocked" update karega
    if (SHEET_URL) {
      await fetch(SHEET_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        body: JSON.stringify({
          status: 'Paid • Sketch Unlocked',
          userName: answers.userName,
          dob: answers.dob,
          lookingFor: answers.lookingFor,
          rashi: answers.rashi,
          ageVibe: answers.ageVibe,
          auraVibe: answers.auraVibe,
          hairStyle: answers.hairStyle,
          loveLanguage: answers.loveLanguage,
          firstDate: answers.firstDate,
          goal: answers.goal,
          whatsappNumber: answers.whatsappNumber,
          paymentId: paymentId
        })
      });
    }
  } catch (err) {
    console.error('Webhook background error:', err);
  }
}

export async function POST(request) {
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

    waitUntil(processWebhookPayment(payment.id, payment.notes || {}, payment));
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
