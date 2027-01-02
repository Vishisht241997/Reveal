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

// The sheet's script skips a payment it has already saved, but it only remembers it for 6 hours
var SHEET_REMEMBERS_S = 6 * 60 * 60;

// The quiz answers of a payment, or { status, error } if it was not paid.
async function loadPaidOrder(paymentId) {
  // No payment, no sketch
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) return { status: 402, error: 'Payment required.' };

  var payRes = await razorpayGet('payments/' + paymentId);
  if (!payRes.ok) {
    return payRes.notFound
      ? { status: 402, error: 'Invalid payment ID.' }
      : { status: 503, error: 'Could not check the payment right now.' };
  }
  var payment = payRes.data;
  if (!['captured', 'authorized'].includes(payment.status) || payment.currency !== 'INR' || !payment.order_id) {
    return { status: 402, error: 'Payment not verified.' };
  }

  // The quiz answers come from the paid order, not from the browser,
  // so one payment can only ever produce its own sketch.
  var orderRes = await razorpayGet('orders/' + encodeURIComponent(payment.order_id));
  if (!orderRes.ok) return { status: 503, error: 'Could not check the order right now.' };
  // create-order.js sets the order's amount, so this also accepts orders made at an older price
  if (Number(payment.amount) < Number(orderRes.data.amount)) return { status: 402, error: 'Payment not verified.' };
  var answers = orderRes.data.notes;
  // A "kind" marks the payment for the customer's own sketch (self.js). It buys no soulmate sketch.
  if (!answers || Array.isArray(answers) || !answers.userName || answers.kind) return { status: 402, error: 'This payment has no Reveal quiz.' };

  return { answers: answers, isReturn: Date.now() / 1000 - Number(payment.created_at) > SHEET_REMEMBERS_S };
}

// Runs a Replicate model and returns the finished prediction. err.permanent = trying again will not help.
// onId, if given, is told the prediction's id, so that a lost answer can be fetched again.
async function predict(model, input, deadline, onId) {
  var headers = { Authorization: 'Bearer ' + process.env.REPLICATE_API_TOKEN };
  var left = function() { return Math.max(1000, deadline - Date.now()); };

  var res = await fetchWithTimeout('https://api.replicate.com/v1/models/' + model + '/predictions', {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json', 'Prefer': 'wait=15' }, headers),
    body: JSON.stringify({ input: input })
  }, Math.min(20000, left()));

  if (!res.ok) {
    var err = new Error('Replicate HTTP ' + res.status);
    err.permanent = res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408;
    throw err;
  }

  var prediction = await res.json();
  if (onId) await onId(prediction.id);
  while ((prediction.status === 'starting' || prediction.status === 'processing') && prediction.urls && prediction.urls.get && Date.now() < deadline) {
    await sleep(1500);
    var poll = await fetchWithTimeout(prediction.urls.get, { headers: headers }, Math.min(8000, left()));
    if (poll.ok) prediction = await poll.json();
  }

  if (!prediction.output || !prediction.output.length) {
    var failed = new Error('Replicate prediction ' + prediction.status);
    failed.refused = prediction.status === 'failed';
    throw failed;
  }
  return prediction;
}

// One image from a Replicate model, as base64
async function runModel(model, input, deadline, onId) {
  var output = (await predict(model, input, deadline, onId)).output;
  var imageUrl = Array.isArray(output) ? output[0] : output;
  var img = await fetchWithTimeout(imageUrl, {}, Math.min(10000, Math.max(1000, deadline - Date.now())));
  if (!img.ok) throw new Error('Image download HTTP ' + img.status);
  return Buffer.from(await img.arrayBuffer()).toString('base64');
}

function generateOnce(prompt, seed, deadline) {
  return runModel('black-forest-labs/flux-schnell', {
    prompt: prompt,
    seed: seed,
    go_fast: true,
    num_outputs: 1,
    aspect_ratio: '3:4',
    output_format: 'jpg',
    output_quality: 85,
    num_inference_steps: 4
  }, deadline);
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

// Old sheet: marks the customer's existing row as paid. Both sites share it, so a customer of the sketch site without a row
// yet gets one that says where it came from. The 3 is the mark of report.js's sketchOnly().
function markLeadPaid(answers, paymentId, ms) {
  return postToSheet('Leads', process.env.GOOGLE_SHEET_WEBHOOK_URL, {
    source: /\|3$/.test(answers.chart || '') ? 'Sketch site' : undefined,
    // The 4 is the mark of report.js's kundaliOnly()
    status: /\|4$/.test(answers.chart || '') ? 'Paid • Report Unlocked' : 'Paid • Sketch Unlocked',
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
    email: answers.email || '',
    paymentId: paymentId
  }, ms);
}

// Newer messages to the leads sheet would be saved as a lead by an older script, so first ask whether the script knows them.
// Each version of the script names what it knows: counts-v1, self-v1.
var RECHECK_MS = 5 * 60 * 1000;
var checks = {};
function leadsScriptKnows(mark) {
  var url = process.env.GOOGLE_SHEET_WEBHOOK_URL, last = checks[mark];
  if (!url) return Promise.resolve(false);
  if (last && (last.knows || Date.now() - last.at < RECHECK_MS)) return last.answer;
  var check = checks[mark] = { at: Date.now() };
  check.answer = fetchWithTimeout(url, { redirect: 'follow' }, 8000).then(async function(r) {
    check.knows = r.ok && (await r.text()).indexOf(mark) !== -1;
    return check.knows;
  }).catch(function() {
    delete checks[mark]; // no answer says nothing about the version, so ask again next time
    return false;
  });
  return check.answer;
}

function isPaid(payment) { return payment.status === 'captured' || payment.status === 'authorized'; }

module.exports = {
  isPaid: isPaid,
  postToSheet: postToSheet,
  leadsScriptKnows: leadsScriptKnows,
  sleep: sleep,
  fetchWithTimeout: fetchWithTimeout,
  runModel: runModel, predict: predict,
  razorpayGet: razorpayGet,
  loadPaidOrder: loadPaidOrder,
  generateSketch: generateSketch,
  saveSketchRow: saveSketchRow,
  markLeadPaid: markLeadPaid
};
