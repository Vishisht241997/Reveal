// The report as the page shows it, for the email. It runs the page's own script from index.html,
// so the report's texts and rules stay in one place.
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var page = null;
function loadPage() {
  if (page) return page;
  var html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  var code = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
  var listen = function() {};
  // Everything the page's script touches while it loads must be here, else neither the email's report nor ask.js works
  var context = vm.createContext({
    window: { addEventListener: listen, location: { search: '', pathname: '/', hostname: '' } },
    document: { addEventListener: listen, referrer: '' }
  });
  vm.runInContext(code, context, { timeout: 2000 });
  // Without the list the report still works, it only leaves out the Lagna for smaller towns
  try { context.addCities(fs.readFileSync(path.join(__dirname, '..', '..', 'cities-in.txt'), 'utf8')); } catch (e) { console.error('City list:', e.message); }
  page = context;
  return page;
}

// The order keeps the newer answers in one text. The page's answersToSend() writes it.
function readExtra(extra) {
  var m = String(extra || '').match(/^Time: (.*?) \| Place: (.*) \| Manglik: (.*?) \| Status: (.*?) \| Wants to know: (.*)$/);
  var out = {};
  if (m) ['birthTime', 'birthPlace', 'manglik', 'status', 'wantToKnow'].forEach(function(k, i) { if (m[i + 1] !== '-') out[k] = m[i + 1]; });
  // Since January 2027 the last one also says what they came for and how work is going: "JobWhen, Career, Looking"
  var last = (out.wantToKnow || '').split(', ');
  if (last.length > 1) { out.wantToKnow = last[0]; out.focus = last[1]; if (last[2]) out.work = last[2]; }
  return out;
}

// Where and when the chart is worked out for, written by the page's answersToSend(). Orders from before it have none.
function readChart(chart) {
  var m = String(chart || '').match(/^(-?[\d.]*),(-?[\d.]*),(\?|-?[\d.]*)\|(\d{4}-\d\d)?(?:\|(\d))?$/), out = {};
  if (!m) return out;
  out.birthPos = m[1] && m[2] ? [Number(m[1]), Number(m[2])] : false;
  out.birthZone = m[3] === '' || m[3] === '?' ? m[3] : Number(m[3]);
  if (m[4]) out.calFrom = m[4];
  if (m[5]) out.rules = Number(m[5]);
  return out;
}

// Orders of the sketch site (the sketch-site branch) bought only the sketch. Every other order bought the report too. Same rule in the sketch site's index.html
function sketchOnly(notes) { return readChart(notes.chart).rules === 3; }

// Since January 2027 this site's orders buy the Kundali and the report, without a sketch. Same rule in hasSketch() of index.html
function kundaliOnly(notes) { return readChart(notes.chart).rules === 4; }

// Returns { hello, rows: [[label, value]], parts: [[heading, text]], calendar, kundali }, all plain text. In parts, null is the place of the calendar.
function buildReport(notes, lang) {
  var p = pageFor(notes, lang);
  var t = p.texts(), r = p.getMatchProfile(), calendar = p.calendarTexts(), name = String(notes.userName || '').replace(/\s+/g, ' ').trim();
  return {
    hello: t.resultHeading(name),
    rows: p.chartList().concat(p.fullChartList(), p.isMarried() ? [] : [[t.repLbl2, r.matchRashi], [t.repLbl3, r.matchScore], [t.repLbl1, r.initial]], [
      [t.repLbl4, r.luckyMonth], [t.repAstro1Lbl, r.grahaText], [t.repAstro2Lbl, r.remedyMeta]
    ]),
    parts: [
      [r.question, r.answer], null, [calendar.careerTitle, calendar.career]].concat(calendar.dasha ? [[calendar.dasha.title, calendar.dasha.text]] : [], [
      [t.repSec1, r.personalityStars + ' ' + r.personalityOpen], [t.repSec2, r.meeting], [t.repSec3, r.advice]
    ]),
    calendar: calendar,
    kundali: kundaliFor(p)
  };
}

// The Kundali's texts, with the address and the key of its picture. Null without a birth date.
function kundaliFor(p) {
  var words = p.kundaliTexts(), t = p.texts();
  if (!words) return null;
  return Object.assign({}, words, {
    picture: 'https://www.thereveal.store/kundali.png?k=' + kundaliCode(p.getKundali()) + '&lang=' + p.currentLang,
    key: p.PLANET_ORDER.map(function(n) { return t.planetShort[n] + ' ' + t.planetPlain[n]; }).join(', ') + (p.currentLang === 'hi' ? '। ' : '. ') + t.kundaliKey
  });
}

// The chart as ten digits in base 12: the sign of the 1st house, then the signs of planets 1 to 9.
// Only this goes into the picture's address, never the name or the birth details.
function kundaliCode(k) {
  return [k.first].concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map(function(n) { return k.signs[n]; })).map(function(s) { return s.toString(12); }).join('');
}
function readKundaliCode(code) {
  if (typeof code !== 'string' || !/^[0-9ab]{10}$/.test(code)) return null;
  var signs = {};
  for (var n = 1; n <= 9; n++) signs[n] = parseInt(code[n], 12);
  return { first: parseInt(code[0], 12), signs: signs };
}

// The page script, set to this customer
function pageFor(notes, lang) {
  var p = loadPage();
  p.currentLang = lang === 'hi' ? 'hi' : 'en';
  p.answers = Object.assign({}, notes, readExtra(notes.extra), readChart(notes.chart));
  return p;
}

module.exports = { kundaliOnly: kundaliOnly, sketchOnly: sketchOnly, buildReport: buildReport, readExtra: readExtra, readChart: readChart, pageFor: pageFor, readKundaliCode: readKundaliCode };
