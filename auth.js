// Broker login. Secrets live in Netlify environment variables, never in the browser.
const crypto = require('crypto'); const E = process.env;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const go = u => ({ statusCode: 302, headers: { Location: u } });
const json = (o, c = 200) => ({ statusCode: c, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
exports.AH = () => ({ 'Content-Type': 'application/json', Accept: 'application/json', 'X-UserType': 'USER', 'X-SourceID': 'WEB', 'X-ClientLocalIP': '127.0.0.1', 'X-ClientPublicIP': '127.0.0.1', 'X-MACAddress': '00:00:00:00:00:00', 'X-PrivateKey': E.ANGEL_API_KEY });
exports.handler = async ev => {
  const q = ev.queryStringParameters || {}, base = 'https://' + ev.headers.host;
  try {
    if (q.broker === 'kite' && !q.request_token) return go(`https://kite.zerodha.com/connect/login?v=3&api_key=${E.KITE_API_KEY}`);
    if (q.request_token) { // Kite sends us back here
      const r = await fetch('https://api.kite.trade/session/token', { method: 'POST', headers: { 'X-Kite-Version': '3', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ api_key: E.KITE_API_KEY, request_token: q.request_token, checksum: sha(E.KITE_API_KEY + q.request_token + E.KITE_API_SECRET) }) }).then(r => r.json());
      if (!r.data) throw new Error(r.message || 'Kite login failed');
      return go(`${base}/#broker=kite&token=${r.data.access_token}`);
    }
    if (q.broker === 'fyers') return go(`https://api-t1.fyers.in/api/v3/generate-authcode?client_id=${E.FYERS_APP_ID}&redirect_uri=${encodeURIComponent(base + '/api/auth')}&response_type=code&state=fyers`);
    if (q.auth_code) { // Fyers sends us back here
      const r = await fetch('https://api-t1.fyers.in/api/v3/validate-authcode', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'authorization_code', appIdHash: sha(E.FYERS_APP_ID + ':' + E.FYERS_SECRET), code: q.auth_code }) }).then(r => r.json());
      if (!r.access_token) throw new Error(r.message || 'Fyers login failed');
      return go(`${base}/#broker=fyers&token=${r.access_token}`);
    }
    if (ev.httpMethod === 'POST') { // Angel One: client code + PIN + TOTP typed on the site
      const b = JSON.parse(ev.body || '{}');
      const r = await fetch('https://apiconnect.angelone.in/rest/auth/angelbroking/user/v1/loginByPassword', { method: 'POST', headers: exports.AH(),
        body: JSON.stringify({ clientcode: b.client, password: b.pin, totp: b.totp }) }).then(r => r.json());
      if (!r.data) throw new Error(r.message || 'Angel One login failed');
      return json({ token: r.data.jwtToken });
    }
    return json({ error: 'Unknown request' }, 400);
  } catch (e) { return ev.httpMethod === 'POST' ? json({ error: e.message }, 401) : go(`${base}/#error=${encodeURIComponent(e.message)}`); }
};
