// The customer's own sketch, drawn from their photo after a second payment.
// The photo only passes through: it is never logged, saved or put in a sheet.
var lib = require('./sketch.js');

// The first drawing uses the cheaper model, the one free redraw uses the one with the better likeness
var MODELS = {
  first: { id: 'prunaai/p-image-edit', input: function(photo, prompt) { return { prompt: prompt, images: [photo] }; } },
  redraw: { id: 'black-forest-labs/flux-kontext-pro', input: function(photo, prompt) { return { prompt: prompt, input_image: photo, aspect_ratio: 'match_input_image', output_format: 'jpg' }; } }
};
// How often one payment may start each model. More than one, so that a failed or lost drawing can be repeated.
var MAX_STARTS = { first: 4, redraw: 2 };
var MAX_EMAILS = 5;
var BUDGET_MS = 45000;

var PROMPT = 'Redraw this exact person as a hand-drawn graphite and charcoal pencil sketch portrait on warm cream paper. ' +
  'Keep the same face shape, eyes, nose, lips, hairstyle, facial hair, glasses and expression so the person is clearly recognisable. ' +
  'Soft pencil shading, fine cross-hatching, centered head and shoulders, plain background, no text. ' +
  'Flattering and youthful: keep the same young age, smooth clear skin, no wrinkles, no lines under the eyes or around the mouth, soft light pencil shading on the face, gentle calm expression.';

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

// A drawing made a moment ago whose answer got lost on the way. Replicate keeps it for about an hour.
async function findDrawn(id) {
  if (!id) return '';
  try {
    var r = await lib.fetchWithTimeout('https://api.replicate.com/v1/predictions/' + encodeURIComponent(id), {
      headers: { Authorization: 'Bearer ' + process.env.REPLICATE_API_TOKEN }
    }, 8000);
    var d = await r.json();
    var url = Array.isArray(d.output) ? d.output[0] : d.output;
    if (!r.ok || !url) return '';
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

  var deadline = Date.now() + BUDGET_MS, model = MODELS[kind], reason = 'busy';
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
      var base64 = await lib.runModel(model.id, model.input(photo, PROMPT), deadline, function(newId) { id = newId; });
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

module.exports = { cleanPhoto: cleanPhoto, loadSelfOrder: loadSelfOrder, saveNotes: saveNotes, drawSelf: drawSelf, MAX_EMAILS: MAX_EMAILS };
