// Collects all raw data for the agents: broker candles + NSE market data + news.
const E = process.env; const { AH } = require('./auth.js');
const IST = d => new Date(d.getTime() + 19800000).toISOString();
const fmt = (d, s) => IST(d).slice(0, s ? 19 : 16).replace('T', ' ');
const safe = async f => { try { return await f(); } catch (e) { console.log('warn', e.message); return null; } };
const J = (u, o) => fetch(u, o).then(r => r.json());
const NA = { nifty: ['99926000', '13', 'NSE:NIFTY50-INDEX', '256265', '%5ENSEI'], bank: ['99926009', '25', 'NSE:NIFTYBANK-INDEX', '260105', '%5ENSEBANK'], sensex: [null, null, null, null, '%5EBSESN'], fin: [null, null, null, null, 'NIFTY_FIN_SERVICE.NS'], mid: [null, null, null, null, 'NIFTY_MID_SELECT.NS'] };

async function candles(b, k, tok, client) {
  const [angel, dhan, fy, kite, yh] = NA[k], now = new Date(), from = new Date(now - 4 * 864e5);
  if (!angel) b = 'none';
  if (b === 'kite') { const r = await J(`https://api.kite.trade/instruments/historical/${kite}/5minute?from=${encodeURIComponent(fmt(from, 1))}&to=${encodeURIComponent(fmt(now, 1))}`, { headers: { 'X-Kite-Version': '3', Authorization: `token ${E.KITE_API_KEY}:${tok}` } });
    if (!r.data) throw new Error(r.message); return r.data.candles.map(c => ({ t: c[0], o: c[1], h: c[2], l: c[3], c: c[4] })); }
  if (b === 'fyers') { const r = await J(`https://api-t1.fyers.in/data/history?symbol=${fy}&resolution=5&date_format=1&range_from=${fmt(from).slice(0, 10)}&range_to=${fmt(now).slice(0, 10)}&cont_flag=1`, { headers: { Authorization: `${E.FYERS_APP_ID}:${tok}` } });
    if (!r.candles) throw new Error(r.message); return r.candles.map(c => ({ t: IST(new Date(c[0] * 1000)), o: c[1], h: c[2], l: c[3], c: c[4] })); }
  if (b === 'angel') { const r = await J('https://apiconnect.angelone.in/rest/secure/angelbroking/historical/v1/getCandleData', { method: 'POST', headers: { ...AH(), Authorization: 'Bearer ' + tok },
      body: JSON.stringify({ exchange: 'NSE', symboltoken: angel, interval: 'FIVE_MINUTE', fromdate: fmt(from), todate: fmt(now) }) });
    if (!r.data) throw new Error(r.message); return r.data.map(c => ({ t: c[0], o: c[1], h: c[2], l: c[3], c: c[4] })); }
  if (b === 'dhan') { const r = await J('https://api.dhan.co/v2/charts/intraday', { method: 'POST', headers: { 'Content-Type': 'application/json', 'access-token': tok, 'client-id': client },
      body: JSON.stringify({ securityId: dhan, exchangeSegment: 'IDX_I', instrument: 'INDEX', interval: '5', fromDate: fmt(from, 1), toDate: fmt(now, 1) }) });
    if (!r.close) throw new Error(r.errorMessage || r.message || 'Dhan data failed'); return r.close.map((_, i) => ({ t: IST(new Date(r.timestamp[i] * 1000)), o: r.open[i], h: r.high[i], l: r.low[i], c: r.close[i] })); }
  const r = await J(`https://query1.finance.yahoo.com/v8/finance/chart/${yh}?interval=5m&range=5d`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const x = r.chart.result[0], q = x.indicators.quote[0];
  return x.timestamp.map((s, i) => ({ t: IST(new Date(s * 1000)), o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i] })).filter(c => c.c != null);
}

async function nse(sym, iname) {
  const H = { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en-US,en;q=0.9' };
  const home = await fetch('https://www.nseindia.com', { headers: H });
  H.Cookie = home.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const g = u => safe(() => J('https://www.nseindia.com' + u, { headers: H }));
  const [idx, banks, oc, fd] = await Promise.all([g('/api/allIndices'), g('/api/equity-stockIndices?index=NIFTY%20BANK'), g('/api/option-chain-indices?symbol=' + sym), g('/api/fiidiiTradeReact')]);
  const o = {}, n50 = idx?.data?.find(x => x.index === 'NIFTY 50'), vx = idx?.data?.find(x => x.index === 'INDIA VIX');
  if (n50) { o.adv = +n50.advances; o.dec = +n50.declines; } if (vx) o.vix = +vx.last;
  const ns = idx?.data?.find(x => x.index === iname); if (ns) { o.sadv = +ns.advances; o.sdec = +ns.declines; }
  o.idx = ['NIFTY 50', 'NIFTY BANK', 'NIFTY FINANCIAL SERVICES', 'NIFTY MIDCAP SELECT', 'INDIA VIX'].map(n => { const x = idx?.data?.find(y => y.index === n); return x ? { n, last: x.last, p: x.percentChange } : null; }).filter(Boolean);
  const big = ['HDFCBANK', 'ICICIBANK', 'SBIN', 'AXISBANK', 'KOTAKBANK'], b = (banks?.data || []).filter(x => big.includes(x.symbol));
  if (b.length) o.bavg = b.reduce((a, x) => a + x.pChange, 0) / b.length;
  if (oc?.filtered) { o.pcr = +(oc.filtered.PE.totOI / oc.filtered.CE.totOI).toFixed(2); const ex = oc.records.expiryDates[0], rows = oc.records.data.filter(r => r.expiryDate === ex); const mx = k => rows.reduce((a, r) => (r[k] && r[k].openInterest > (a.oi || 0) ? { s: r.strikePrice, oi: r[k].openInterest } : a), {}); o.callWall = mx('CE').s; o.putWall = mx('PE').s; }
  (fd || []).forEach(r => { const v = parseFloat(String(r.netValue).replace(/,/g, '')); if (/FII/.test(r.category)) o.fii = v; else if (/DII/.test(r.category)) o.dii = v; });
  for (let i = 1; i <= 5 && o.fut == null; i++) { const d = new Date(Date.now() - i * 864e5), p = n => String(n).padStart(2, '0');
    const t = await fetch(`https://archives.nseindia.com/content/nsccl/fao_participant_oi_${p(d.getDate())}${p(d.getMonth() + 1)}${d.getFullYear()}.csv`, { headers: H });
    if (t.ok) { const row = (await t.text()).split('\n').map(l => l.split(',')).find(r => r[0].trim().toUpperCase() === 'FII'); if (row) o.fut = +(100 * row[1] / (+row[1] + +row[2])).toFixed(1); break; } }
  return o;
}
async function banks() {
  const r = await Promise.all(['HDFCBANK', 'ICICIBANK', 'SBIN', 'AXISBANK', 'KOTAKBANK'].map(s => J(`https://query1.finance.yahoo.com/v8/finance/chart/${s}.NS?interval=1d&range=5d`, { headers: { 'User-Agent': 'Mozilla/5.0' } }).then(x => { const c = x.chart.result[0].indicators.quote[0].close.filter(v => v != null); return (c.at(-1) / c.at(-2) - 1) * 100; })));
  return r.reduce((a, b) => a + b, 0) / r.length;
}
async function news() {
  const out = [];
  for (const q of ['Nifty OR Sensex OR RBI OR FII OR banks', 'crude oil OR Wall Street OR Fed OR Asian markets']) {
    const x = await (await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:1d')}&hl=en-IN&gl=IN&ceid=IN:en`)).text();
    out.push(...[...x.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/g)].slice(0, 8).map(m => m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"')));
  } return out;
}
exports.handler = async ev => {
  const { broker = 'none', token, client, index = 'bank' } = JSON.parse(ev.body || '{}'); const warn = []; let src = broker;
  const get = async k => { try { return await candles(broker, k, token, client); } catch (e) { warn.push(`${broker} data failed (${e.message}); used free delayed data`); src = 'free data'; return candles('none', k); } };
  const SY = { nifty: 'NIFTY', bank: 'BANKNIFTY', fin: 'FINNIFTY', mid: 'MIDCPNIFTY', sensex: 'NIFTY' };
  const [nifty, bank, ex, m, nw] = await Promise.all([get('nifty'), get('bank'), NA[index] && !['nifty', 'bank'].includes(index) ? get(index) : null, safe(() => nse(SY[index] || 'NIFTY', { nifty: 'NIFTY 50', bank: 'NIFTY BANK', fin: 'NIFTY FINANCIAL SERVICES', mid: 'NIFTY MIDCAP SELECT' }[index])), safe(news)]);
  const mm = m || {}; if (mm.bavg == null) { const b = await safe(banks); if (b != null) mm.bavg = b; }
  const sel = ex || (index === 'nifty' ? nifty : bank);
  return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ src, warn: [...new Set(warn)], nifty, bank, sel, index, ...mm, news: nw || [] }) };
};
