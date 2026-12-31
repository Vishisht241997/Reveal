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
    kundali: p.kundaliTexts()
  };
}

// The page script, set to this customer
function pageFor(notes, lang) {
  var p = loadPage();
  p.currentLang = lang === 'hi' ? 'hi' : 'en';
  p.answers = Object.assign({}, notes, readExtra(notes.extra), readChart(notes.chart));
  return p;
}

module.exports = { buildReport: buildReport, readExtra: readExtra, pageFor: pageFor };
