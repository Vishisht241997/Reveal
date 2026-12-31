// The second payment, ₹49: three questions answered from the Kundali (ask.js), and the customer's own sketch, drawn from their photo.
// The photo only passes through: it is never logged, saved or put in a sheet. The finished sketch and frame are.
var lib = require('./sketch.js');

// Its maker may keep photos and train on them, so the page's consent text and the Privacy Policy say that our "AI partner" may do so. Change them together with this.
var MODEL = 'black-forest-labs/flux-kontext-pro';
// How often one payment may start the first drawing and the free redraw. More than one, so that a failed or lost drawing can be repeated.
var MAX_STARTS = { first: 4, redraw: 2 };
var MAX_EMAILS = 5;
var BUDGET_MS = 45000;

var PROMPT = 'Redraw this exact person as a hand-drawn graphite and charcoal pencil sketch portrait on warm cream paper. ' +
  'Keep the same face shape, eyes, nose, lips, hairstyle, beard, glasses, forehead mark and expression so the person is clearly recognisable. ' +
  'Realistic soft pencil shading, fine cross-hatching, centered head and shoulders, plain empty paper background, monochrome, no text. ' +
  'Flattering: keep the same age and do not make the person look older, smooth clear skin, no added wrinkles or lines.';

// The page sends a small JPEG that it drew itself. Returns it as a data URL, or '' if it is anything else.
function cleanPhoto(value) {
  var m = String(value || '').match(/^data:image\/jpeg;base64,(\/9j\/[A-Za-z0-9+/]+={0,2})$/);
  return m && m[1].length <= 1200000 ? m[0] : '';
}

// { orderId, notes } of a paid own-sketch order, or { status, error }
async function loadSelfOrder(paymentId) {
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) return { status: 402, error: 'Payment required.' };
  var pay = await lib.razorpayGet('payments/' + paymentId);
  if (!pay.ok) return pay.notFound ? { status: 402, error: 'Invalid payment ID.' } : { status: 503, error: 'Could not check the payment right now.' };
  var p = pay.data;
  if (!['captured', 'authorized'].includes(p.status) || p.currency !== 'INR' || !p.order_id) return { status: 402, error: 'Payment not verified.' };
  var order = await lib.razorpayGet('orders/' + encodeURIComponent(p.order_id));
  if (!order.ok) return { status: 503, error: 'Could not check the order right now.' };
  var notes = order.data.notes;
  if (!notes || notes.kind !== 'self' || Number(p.amount) < Number(order.data.amount)) return { status: 402, error: 'Payment not verified.' };
  return { orderId: p.order_id, notes: notes };
}

// There is no database, so the order's own notes remember what this payment has used.
// If Razorpay cannot save them, the paying customer still gets the sketch.
async function saveNotes(order, changes) {
  Object.assign(order.notes, changes);
  var auth = Buffer.from(process.env.RAZORPAY_KEY_ID + ':' + process.env.RAZORPAY_KEY_SECRET).toString('base64');
  try {
    var r = await lib.fetchWithTimeout('https://api.razorpay.com/v1/orders/' + encodeURIComponent(order.orderId), {
      method: 'PATCH',
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: order.notes })
    }, 8000);
    if (!r.ok) throw new Error('HTTP ' + r.status);
  } catch (e) {
    console.error('Order notes not saved:', e.message);
  }
}

// What a model made a moment ago, when the answer got lost on the way. Replicate keeps it for about an hour.
async function findOutput(id) {
  if (!id) return '';
  try {
    var r = await lib.fetchWithTimeout('https://api.replicate.com/v1/predictions/' + encodeURIComponent(id), {
      headers: { Authorization: 'Bearer ' + process.env.REPLICATE_API_TOKEN }
    }, 8000);
    var d = await r.json();
    return r.ok && d.output || '';
  } catch (e) { return ''; }
}
async function findDrawn(id) {
  var output = await findOutput(id), url = Array.isArray(output) ? output[0] : output;
  if (!url) return '';
  try {
    var img = await lib.fetchWithTimeout(url, {}, 10000);
    return img.ok ? Buffer.from(await img.arrayBuffer()).toString('base64') : '';
  } catch (e) { return ''; }
}

// Returns { base64, redrawn } or { status, reason }. reason: photo = send one, refused = try another one, used = nothing left, busy = try again
async function drawSelf(order, photo, redraw) {
  var n = order.notes;
  // The redraw belongs to a customer who has seen a first sketch
  var kind = redraw && n.firstId ? 'redraw' : 'first';
  var kept = kind === 'redraw' ? await findDrawn(n.redrawId) : (await findDrawn(n.redrawId) || await findDrawn(n.firstId));
  if (kept) return { base64: kept, redrawn: !!n.redrawId };
  if (!photo) return { status: 409, reason: 'photo' };

  var deadline = Date.now() + BUDGET_MS, reason = 'busy';
  for (var i = 0; i < 2; i++) {
    var used = Number(n[kind + 'Starts'] || 0);
    if (used >= MAX_STARTS[kind]) return { status: 403, reason: i ? reason : 'used' };
    if (i) {
      if (Date.now() + 8000 > deadline) break;
      await lib.sleep(1500);
    }
    var started = {};
    started[kind + 'Starts'] = String(used + 1);
    await saveNotes(order, started);
    var id = '';
    try {
      var base64 = await lib.runModel(MODEL, { prompt: PROMPT, input_image: photo, aspect_ratio: 'match_input_image', output_format: 'jpg' }, deadline, function(newId) { id = newId; });
      var done = {};
      done[kind + 'Id'] = String(id);
      await saveNotes(order, done);
      return { base64: base64, redrawn: kind === 'redraw' };
    } catch (e) {
      console.error('Own sketch (' + kind + ') failed:', e.message);
      reason = e.refused ? 'refused' : 'busy';
      // The same photo would be refused again
      if (e.permanent || e.refused) break;
      // It may have been drawn and only the download failed
      var late = await findDrawn(id);
      if (late) {
        var found = {};
        found[kind + 'Id'] = String(id);
        await saveNotes(order, found);
        return { base64: late, redrawn: kind === 'redraw' };
      }
    }
  }
  return { status: 503, reason: reason };
}

// Selling starts only once every sale can be recorded: the leads sheet needs the script version that knows about it.
async function canSell() {
  if (!process.env.SKETCH_LINK_SHEET_URL || !process.env.REPLICATE_API_TOKEN) return false;
  return lib.leadsScriptKnows('self-v1');
}

async function twice(save) { return await save() || save(); }

// Leads sheet: marks the second payment on the customer's own row, next to the first one. The script counts a payment once.
async function recordPaid(notes, paymentId) {
  if (!await twice(function() { return lib.leadsScriptKnows('self-v1'); })) {
    console.error('Own sketch payment not in the leads sheet:', paymentId);
    return false;
  }
  return twice(function() {
    return lib.postToSheet('Leads (own sketch)', process.env.GOOGLE_SHEET_WEBHOOK_URL, {
      selfPaid: true,
      paymentId: paymentId,
      forPayment: notes.forPayment || '',
      userName: notes.userName || '',
      whatsappNumber: notes.whatsappNumber || ''
    }, 20000);
  });
}

// Sketch links sheet: one row per picture. The script skips an id it has just saved, so each picture has its own.
function savePicture(notes, paymentId, what, redrawn, base64) {
  var label = what === 'frame' ? '₹49 dono ek frame mein' : '₹49 apna sketch';
  return twice(function() {
    return lib.saveSketchRow({
      userName: (notes.userName || 'Customer') + ' (' + label + (redrawn ? ', dobara' : '') + ')',
      whatsappNumber: notes.whatsappNumber
    }, paymentId + '-' + what + (redrawn ? '-2' : ''), base64, 30000);
  });
}

module.exports = { canSell: canSell, recordPaid: recordPaid, savePicture: savePicture, PROMPT: PROMPT, MODEL: MODEL, cleanPhoto: cleanPhoto, loadSelfOrder: loadSelfOrder, saveNotes: saveNotes, findOutput: findOutput, drawSelf: drawSelf, MAX_EMAILS: MAX_EMAILS };
