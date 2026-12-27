function hashToSeed(str) {
  var hash = 2166136261;
  for (var i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 2147483646 + 1;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  var REPLICATE_API_TOKEN = process.env.REPLICATE_API_TOKEN;
  if (!REPLICATE_API_TOKEN) {
    return res.status(500).json({ error: 'Server configuration missing.' });
  }

  try {
    var body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    var answers = body.answers || {};
    var paymentId = body.paymentId || '';

    var RZP_KEY = process.env.RAZORPAY_KEY_ID;
    var RZP_SECRET = process.env.RAZORPAY_KEY_SECRET;
    if (RZP_KEY && RZP_SECRET && paymentId) {
      var auth = Buffer.from(RZP_KEY + ':' + RZP_SECRET).toString('base64');
      var rzpRes = await fetch('https://api.razorpay.com/v1/payments/' + encodeURIComponent(paymentId), {
        headers: { Authorization: 'Basic ' + auth }
      });
      if (!rzpRes.ok) {
        return res.status(402).json({ error: 'Invalid payment ID.' });
      }
      var rzpData = await rzpRes.json();
      if (!['captured', 'authorized'].includes(rzpData.status) || Number(rzpData.amount) < 2100) {
        return res.status(402).json({ error: 'Payment not verified.' });
      }
    }

    var LINK_SHEET_URL = process.env.SKETCH_LINK_SHEET_URL;
    if (LINK_SHEET_URL && paymentId) {
      var cCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var cTimer = cCtrl ? setTimeout(function() { cCtrl.abort(); }, 2500) : null;
      try {
        await fetch(LINK_SHEET_URL + '?claimPaymentId=' + encodeURIComponent(paymentId), {
          redirect: 'follow',
          signal: cCtrl ? cCtrl.signal : undefined
        });
      } catch (e) {}
      if (cTimer) clearTimeout(cTimer);
    }

    var seedKey = [
      String(answers.userName || '').trim().toLowerCase(),
      answers.dob || '',
      answers.lookingFor || '',
      answers.rashi || '',
      answers.ageVibe || '',
      answers.auraVibe || '',
      answers.hairStyle || '',
      answers.loveLanguage || '',
      answers.firstDate || '',
      answers.goal || ''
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
    if (!replicateRes.ok) {
      return res.status(500).json({ error: prediction.detail || 'Sketch generation failed.' });
    }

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
    if (!imageUrl) {
      return res.status(500).json({ error: 'Could not generate portrait.' });
    }

    var imgFetch = await fetch(imageUrl);
    var base64 = Buffer.from(await imgFetch.arrayBuffer()).toString('base64');

    // Nayi Sheet + Google Drive Link Save
    if (LINK_SHEET_URL) {
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = controller ? setTimeout(function() { controller.abort(); }, 6000) : null;
      try {
        await fetch(LINK_SHEET_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          redirect: 'follow',
          signal: controller ? controller.signal : undefined,
          body: JSON.stringify({
            userName: answers.userName || '',
            whatsappNumber: answers.whatsappNumber || '',
            imageBase64: base64,
            paymentId: paymentId
          })
        });
      } catch (e) {}
      if (timer) clearTimeout(timer);
    }

    // Purani Sheet mein sirf existing row ko "Paid • Sketch Unlocked" update karega
    var SHEET_URL = process.env.GOOGLE_SHEET_WEBHOOK_URL;
    if (SHEET_URL && paymentId) {
      var sCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var sTimer = sCtrl ? setTimeout(function() { sCtrl.abort(); }, 4000) : null;
      try {
        await fetch(SHEET_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          redirect: 'follow',
          signal: sCtrl ? sCtrl.signal : undefined,
          body: JSON.stringify({
            status: 'Paid • Sketch Unlocked',
            userName: answers.userName || '',
            dob: answers.dob || '',
            lookingFor: answers.lookingFor || '',
            rashi: answers.rashi || '',
            ageVibe: answers.ageVibe || '',
            auraVibe: answers.auraVibe || '',
            hairStyle: answers.hairStyle || '',
            loveLanguage: answers.loveLanguage || '',
            firstDate: answers.firstDate || '',
            goal: answers.goal || '',
            whatsappNumber: answers.whatsappNumber || '',
            paymentId: paymentId
          })
        });
      } catch (e) {}
      if (sTimer) clearTimeout(sTimer);
    }

    return res.status(200).json({
      imageDataUrl: 'data:image/jpeg;base64,' + base64
    });
  } catch (err) {
    return res.status(500).json({ error: 'Server error: ' + err.message });
  }
};
