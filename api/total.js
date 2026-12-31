var lib = require('./_lib/sketch.js');

// How many people have filled in the form: the different numbers in the leads sheet. Null when the sheet's script cannot say.
module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  var total = null;
  try {
    var url = process.env.GOOGLE_SHEET_WEBHOOK_URL;
    if (url && await lib.leadsScriptKnows('total-v1')) {
      var answer = await lib.fetchWithTimeout(url + '?total=1', { redirect: 'follow' }, 8000), data = await answer.json();
      if (answer.ok && Number.isInteger(data.total) && data.total >= 0) total = data.total;
    }
  } catch (err) {
    console.error('Total not read:', err.message);
  }
  // Many visitors share one look at the sheet
  res.setHeader('Cache-Control', total === null ? 'public, s-maxage=60' : 'public, s-maxage=120, stale-while-revalidate=3600');
  return res.status(200).json({ total: total });
};
