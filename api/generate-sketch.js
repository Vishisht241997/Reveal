// File path: api/generate-sketch.js (Reveal — Replicate + Google Sheet Logger)
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const REPLICATE_API_TOKEN = process.env.REPLICATE_API_TOKEN;
  if (!REPLICATE_API_TOKEN) {
    return res.status(500).json({ error: 'Server configuration missing.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const answers = body.answers || {};
    const paymentId = body.paymentId || '';

    // Optional Security: Agar Vercel mein Razorpay keys set hain toh payment verify karega
    const RZP_KEY = process.env.RAZORPAY_KEY_ID;
    const RZP_SECRET = process.env.RAZORPAY_KEY_SECRET;
    if (RZP_KEY && RZP_SECRET) {
      if (!paymentId) {
        return res.status(402).json({ error: 'Payment ID missing. Please complete ₹21 payment.' });
      }
      const auth = Buffer.from(`${RZP_KEY}:${RZP_SECRET}`).toString('base64');
      const rzpRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        headers: { Authorization: `Basic ${auth}` }
      });
      if (!rzpRes.ok) {
        return res.status(402).json({ error: 'Invalid payment ID.' });
      }
      const rzpData = await rzpRes.json();
      if (!['captured', 'authorized'].includes(rzpData.status) || Number(rzpData.amount) < 2100) {
        return res.status(402).json({ error: 'Payment not verified.' });
      }
    }

    // Google Sheet mein "Sketch Unlocked" log bhejna (non-blocking)
    const SHEET_URL = process.env.GOOGLE_SHEET_WEBHOOK_URL;
    if (SHEET_URL) {
      fetch(SHEET_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        body: JSON.stringify({
          status: 'Sketch Unlocked',
          ...answers,
          paymentId
        })
      }).catch(() => {});
    }

    const genderWord = answers.lookingFor === 'Female' ? 'Indian woman' : 'Indian man';
    const ageMap = { '18-24': 'early 20s', '25-30': 'late 20s', '31-36': 'early 30s', '36+': 'late 30s' };
    const ageText = ageMap[answers.ageVibe] || 'mid 20s';
    const hairMap = {
      wavy: 'soft natural wavy hair',
      classic: 'neat classic styled hair',
      curly: 'soft curly artistic hair',
      simple: 'simple natural hair'
    };
    const hairText = hairMap[answers.hairStyle] || 'natural dark hair';
    const vibeText = answers.auraVibe || 'warm kind smile and expressive gentle eyes';
    const traditionalHint = vibeText.includes('Traditional')
      ? (answers.lookingFor === 'Female' ? ', wearing subtle traditional jhumka earrings and tiny bindi' : ', wearing subtle classic Indian kurta collar')
      : '';

    const prompt = `Authentic hand-drawn graphite and charcoal pencil sketch portrait of an attractive ${genderWord} in ${ageText}, ${hairText}, ${vibeText}${traditionalHint}, realistic soulful eyes, soft pencil shading and fine cross-hatching on textured warm cream sketch paper, centered head and shoulders portrait, monochrome charcoal sketch art style, clean composition, no text, no watermark`;

    const replicateRes = await fetch('https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${REPLICATE_API_TOKEN}`,
        'Content-Type': 'application/json',
        'Prefer': 'wait=50'
      },
      body: JSON.stringify({
        input: {
          prompt,
          go_fast: true,
          num_outputs: 1,
          aspect_ratio: '3:4',
          output_format: 'jpg',
          output_quality: 85,
          num_inference_steps: 4
        }
      })
    });

    let prediction = await replicateRes.json();
    if (!replicateRes.ok) {
      return res.status(500).json({ error: prediction.detail || 'Sketch generation failed.' });
    }

    let tries = 0;
    while (prediction.status !== 'succeeded' && prediction.status !== 'failed' && prediction.urls?.get && tries < 8) {
      await new Promise(r => setTimeout(r, 1500));
      const pollRes = await fetch(prediction.urls.get, {
        headers: { Authorization: `Bearer ${REPLICATE_API_TOKEN}` }
      });
      prediction = await pollRes.json();
      tries++;
    }

    const imageUrl = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
    if (!imageUrl) {
      return res.status(500).json({ error: 'Could not generate portrait.' });
    }

    const imgFetch = await fetch(imageUrl);
    const arrayBuffer = await imgFetch.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString('base64');

    return res.status(200).json({
      imageDataUrl: `data:image/jpeg;base64,${base64}`
    });
  } catch (err) {
    return res.status(500).json({ error: 'Server error: ' + err.message });
  }
};
