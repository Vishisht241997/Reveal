// Shared by generate-sketch.js (customer on the page) and razorpay-webhook.mjs (backup).
// Folders starting with "_" are not exposed as API routes by Vercel.

var MAX_ATTEMPTS = 3;
var TOTAL_BUDGET_MS = 45000;

function sleep(ms) {
  return new Promise(function(r) { setTimeout(r, ms); });
}

function fetchWithTimeout(url, options, ms) {
  return fetch(url, Object.assign({}, options, { signal: AbortSignal.timeout(ms) }));
}

function hashToSeed(str) {
  var hash = 2166136261;
  for (var i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 2147483646 + 1;
}

function seedFor(answers) {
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
  return hashToSeed(seedKey);
}

function buildPrompt(answers) {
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

  return 'Authentic hand-drawn graphite and charcoal pencil sketch portrait of an attractive ' +
    genderWord + ' in ' + (ageMap[answers.ageVibe] || 'mid 20s') + ', ' +
    (hairMap[answers.hairStyle] || 'natural dark hair') + ', ' + vibeText + traditionalHint +
    ', realistic soulful eyes, soft pencil shading and fine cross-hatching on textured warm cream sketch paper, centered head and shoulders portrait, monochrome charcoal sketch art style, clean composition, no text, no watermark';
}

// GET from the Razorpay API. Network errors and 5xx/429 are retried once.
async function razorpayGet(path) {
  var auth = Buffer.from(process.env.RAZORPAY_KEY_ID + ':' + process.env.RAZORPAY_KEY_SECRET).toString('base64');
  for (var i = 0; i < 2; i++) {
    if (i) await sleep(1000);
    try {
      var r = await fetchWithTimeout('https://api.razorpay.com/v1/' + path, { headers: { Authorization: 'Basic ' + auth } }, 8000);
      if (r.ok) return { ok: true, data: await r.json() };
      if (r.status < 500 && r.status !== 429) return { ok: false, notFound: r.status === 400 || r.status === 404 };
    } catch (e) {}
  }
  return { ok: false, notFound: false };
}

// One image from Replicate. err.permanent = trying again will not help.
async function generateOnce(prompt, seed, deadline) {
  var headers = { Authorization: 'Bearer ' + process.env.REPLICATE_API_TOKEN };
  var left = function() { return Math.max(1000, deadline - Date.now()); };

  var res = await fetchWithTimeout('https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions', {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json', 'Prefer': 'wait=15' }, headers),
    body: JSON.stringify({
      input: {
        prompt: prompt,
        seed: seed,
        go_fast: true,
        num_outputs: 1,
        aspect_ratio: '3:4',
        output_format: 'jpg',
        output_quality: 85,
        num_inference_steps: 4
      }
    })
  }, Math.min(20000, left()));

  if (!res.ok) {
    var err = new Error('Replicate HTTP ' + res.status);
    err.permanent = res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408;
    throw err;
  }

  var prediction = await res.json();
  while ((prediction.status === 'starting' || prediction.status === 'processing') && prediction.urls && prediction.urls.get && Date.now() < deadline) {
    await sleep(1500);
    var poll = await fetchWithTimeout(prediction.urls.get, { headers: headers }, Math.min(8000, left()));
    if (poll.ok) prediction = await poll.json();
  }

  var imageUrl = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
  if (!imageUrl) throw new Error('Replicate prediction ' + prediction.status);

  var img = await fetchWithTimeout(imageUrl, {}, Math.min(10000, left()));
  if (!img.ok) throw new Error('Image download HTTP ' + img.status);
  return Buffer.from(await img.arrayBuffer()).toString('base64');
}

// Returns the sketch as base64, trying up to 3 times. Throws if every try fails.
async function generateSketch(answers) {
  var prompt = buildPrompt(answers);
  var seed = seedFor(answers);
  var deadline = Date.now() + TOTAL_BUDGET_MS;
  var lastErr;
  for (var attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt) {
      if (Date.now() + 5000 > deadline) break;
      await sleep(1500 * attempt);
    }
    try {
      // The first try keeps the usual seed; a retry changes it in case that image was the problem
      return await generateOnce(prompt, seed + attempt, deadline);
    } catch (e) {
      lastErr = e;
      console.error('Sketch attempt ' + (attempt + 1) + ' failed:', e.message);
      if (e.permanent) break;
    }
  }
  throw lastErr;
}

async function postToSheet(label, url, payload, ms) {
  if (!url) return false;
  try {
    var r = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      body: JSON.stringify(payload)
    }, ms);
    var data = await r.json();
    if (!data.ok) throw new Error(data.error || 'not saved');
    return true;
  } catch (e) {
    console.error(label + ' sheet error:', e.message);
    return false;
  }
}

// New sheet: name, number, sketch link. An empty image adds the row without a link.
function saveSketchRow(answers, paymentId, base64, ms) {
  return postToSheet('Sketch link', process.env.SKETCH_LINK_SHEET_URL, {
    userName: answers.userName || '',
    whatsappNumber: answers.whatsappNumber || '',
    imageBase64: base64 || '',
    paymentId: paymentId
  }, ms);
}

// Old sheet: marks the customer's existing row as paid.
function markLeadPaid(answers, paymentId, ms) {
  return postToSheet('Leads', process.env.GOOGLE_SHEET_WEBHOOK_URL, {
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
    extra: answers.extra || '',
    paymentId: paymentId
  }, ms);
}

module.exports = {
  sleep: sleep,
  razorpayGet: razorpayGet,
  generateSketch: generateSketch,
  saveSketchRow: saveSketchRow,
  markLeadPaid: markLeadPaid
};
