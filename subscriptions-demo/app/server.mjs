// Synthetic demo: two plans (Free, Pro) and one gated feature ("Priority export"). Stripe TEST-MODE style subscriptions over HTTP.
// Rule chosen: upgrade, downgrade and cancel all take effect IMMEDIATELY (no period-end timing, no proration money).
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.APP_PORT || 4200);
const STRIPE = (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/$/, '');
const KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_mock';
// Seeded defects: 'downgrade-keeps-unlocked' (Stripe changes, feature stays unlocked); 'upgrade-duplicates' (upgrade creates a 2nd subscription).
const DEFECT = process.env.DEFECT || '';
// Mock uses fixed ids; real test mode needs real price ids (see live/setup.mjs).
const PRICE = { free: process.env.PRICE_FREE || 'price_free', pro: process.env.PRICE_PRO || 'price_pro' };
const RUN = process.env.DEMO_RUN_ID || '';
const accounts = new Map(); // id -> {id, customer, subscription, plan: 'free'|'pro'|'none', message}

async function stripe(method, path, params) {
  const headers = { Authorization: `Bearer ${KEY}` };
  let url = STRIPE + path, body;
  if (method === 'GET') url += '?' + new URLSearchParams(params || {});
  else if (method === 'POST') { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(params || {}); }
  const r = await fetch(url, { method, headers, body });
  return { status: r.status, json: await r.json() };
}
const page = (title, inner) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>
<body><main><h1>${title}</h1><p><em>Synthetic ProofSkiff demo. Stripe test mode. AI-delivered. Not a real shop.</em></p>${inner}</main></body></html>`;
const send = (res, code, html) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); };
const redirect = (res, to) => { res.writeHead(303, { Location: to }); res.end(); };

function accountPage(a) {
  const unlocked = a.plan === 'pro';
  const btn = (act, label, t) => `<form method="post" action="/accounts/${a.id}/${act}"><button type="submit" data-testid="${t}">${label}</button></form>`;
  const actions = a.plan === 'free' ? btn('upgrade', 'Upgrade to Pro', 'upgrade')
    : a.plan === 'pro' ? btn('downgrade', 'Downgrade to Free', 'downgrade') + btn('cancel', 'Cancel subscription', 'cancel') : '';
  return page(`Account ${a.id}`, `<p>Plan: <strong data-testid="plan">${a.plan}</strong></p>
<p>Subscription: <code data-testid="sub">${a.subscription || ''}</code></p><p data-testid="message">${a.message || ''}</p>
<section><h2>Priority export (Pro feature)</h2>${unlocked
    ? '<p data-testid="feature-unlocked">Priority export is available.</p><a href="/accounts/' + a.id + '/export" data-testid="export-link">Run priority export</a>'
    : '<p data-testid="feature-locked">Locked. Upgrade to Pro to use priority export.</p>'}</section>${actions}`);
}

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(/^\/accounts\/([\w-]+)(?:\/(upgrade|downgrade|cancel|export))?$/);
    if (u.pathname === '/health') return send(res, 200, 'ok');
    if (u.pathname === '/' && req.method === 'GET') {
      return send(res, 200, page('Demo plans', `<p>Free: $0. Pro: $49/month, adds priority export.</p>
<form method="post" action="/accounts"><button type="submit" data-testid="signup">Sign up (Free)</button></form>`));
    }
    if (u.pathname === '/accounts' && req.method === 'POST') {
      const c = await stripe('POST', '/v1/customers', { email: 'synthetic@example.test', ...(RUN ? { 'metadata[proofskiff_demo_run]': RUN, payment_method: 'pm_card_visa', 'invoice_settings[default_payment_method]': 'pm_card_visa' } : {}) });
      const s = await stripe('POST', '/v1/subscriptions', { customer: c.json.id, 'items[0][price]': PRICE.free });
      const a = { id: 'acct_' + crypto.randomBytes(4).toString('hex'), customer: c.json.id, subscription: s.json.id, plan: 'free' };
      accounts.set(a.id, a); return redirect(res, `/accounts/${a.id}`);
    }
    if (m) {
      const a = accounts.get(m[1]);
      if (!a) return send(res, 404, page('Not found', ''));
      if (!m[2] && req.method === 'GET') return send(res, 200, accountPage(a));
      if (m[2] === 'export' && req.method === 'GET') { // the gate is enforced server-side, not just hidden in the UI
        return a.plan === 'pro' ? send(res, 200, page('Priority export', '<p data-testid="export-ok">Export complete.</p>'))
          : send(res, 403, page('Pro required', '<p data-testid="export-denied">This feature needs the Pro plan.</p>'));
      }
      if (req.method !== 'POST') return send(res, 405, 'method');
      if (m[2] === 'upgrade' && a.plan === 'free') {
        let ok;
        if (DEFECT === 'upgrade-duplicates') {
          ok = (await stripe('POST', '/v1/subscriptions', { customer: a.customer, 'items[0][price]': PRICE.pro })).status === 200;
        } else {
          const cur = (await stripe('GET', '/v1/subscriptions', { customer: a.customer })).json.data[0];
          ok = (await stripe('POST', `/v1/subscriptions/${cur.id}`, { 'items[0][id]': cur.items.data[0].id, 'items[0][price]': PRICE.pro })).status === 200;
        }
        if (ok) { a.plan = 'pro'; a.message = 'Upgraded to Pro.'; } else a.message = 'Upgrade failed.';
      } else if (m[2] === 'downgrade' && a.plan === 'pro') {
        const cur = (await stripe('GET', '/v1/subscriptions', { customer: a.customer })).json.data[0];
        const r = await stripe('POST', `/v1/subscriptions/${cur.id}`, { 'items[0][id]': cur.items.data[0].id, 'items[0][price]': PRICE.free });
        if (r.status === 200) { if (DEFECT !== 'downgrade-keeps-unlocked') a.plan = 'free'; a.message = 'Downgraded to Free.'; } else a.message = 'Downgrade failed.';
      } else if (m[2] === 'cancel' && a.plan === 'pro') {
        const cur = (await stripe('GET', '/v1/subscriptions', { customer: a.customer })).json.data[0];
        const r = await stripe('DELETE', `/v1/subscriptions/${cur.id}`);
        if (r.status === 200) { a.plan = 'none'; a.message = 'Subscription cancelled.'; } else a.message = 'Cancel failed.';
      }
      return redirect(res, `/accounts/${a.id}`);
    }
    send(res, 404, page('Not found', ''));
  } catch (e) { send(res, 500, page('Error', `<pre>${String(e.message)}</pre>`)); }
}).listen(PORT, () => console.log(`subscriptions demo on :${PORT}${DEFECT ? ', DEFECT=' + DEFECT : ''}`));
