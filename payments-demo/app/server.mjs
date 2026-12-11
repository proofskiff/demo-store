// Synthetic demo checkout with a Stripe TEST-MODE payment path. No real customers, no real money.
// Talks to Stripe over HTTP at STRIPE_API_BASE. CI points that at mock-stripe/ (see README).
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.APP_PORT || 4100);
const STRIPE = (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/$/, '');
const KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_mock';
// Seeded defect for the "Hold" demonstration: a refund succeeds at Stripe but the order stays "paid".
const DEFECT = process.env.DEFECT || '';

// Test cards -> Stripe's documented test PaymentMethod tokens (no raw card data is sent to the API).
const TEST_CARDS = {
  '4242424242424242': 'pm_card_visa',
  '4000000000000002': 'pm_card_chargeDeclined',
};
const PRICE_CENTS = 4900;
const orders = new Map(); // id -> {id,status,amountCents,paymentIntent,chargeId,refundId,message}

async function stripe(method, path, params, idem) {
  const headers = { Authorization: `Bearer ${KEY}` };
  let url = STRIPE + path, body;
  if (method === 'GET') url += '?' + new URLSearchParams(params || {});
  else { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(params || {}); }
  if (idem) headers['Idempotency-Key'] = idem;
  const r = await fetch(url, { method, headers, body });
  return { status: r.status, json: await r.json() };
}

const page = (title, inner) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>
<body><main><h1>${title}</h1><p><em>Synthetic ProofSkiff demo. Stripe test mode. AI-delivered. Not a real shop.</em></p>${inner}</main></body></html>`;
const send = (res, code, html, extra = {}) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', ...extra }); res.end(html); };
const redirect = (res, to) => { res.writeHead(303, { Location: to }); res.end(); };
const readForm = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => ok(Object.fromEntries(new URLSearchParams(d)))); });

function orderPage(o) {
  const dollars = (o.amountCents / 100).toFixed(2);
  let actions = '';
  if (o.status === 'pending' || o.status === 'payment_failed') {
    actions = `<form method="post" action="/orders/${o.id}/pay"><label>Card number <input name="card" data-testid="card" autocomplete="off"></label>
<button type="submit" data-testid="pay">Pay $${dollars}</button></form>
<form method="post" action="/orders/${o.id}/cancel"><button type="submit" data-testid="cancel">Cancel order</button></form>`;
  } else if (o.status === 'paid') {
    actions = `<form method="post" action="/orders/${o.id}/refund"><button type="submit" data-testid="refund">Refund in full</button></form>`;
  }
  return page(`Order ${o.id}`, `<p>Item: Demo plan, $${dollars}</p>
<p>Status: <strong data-testid="status">${o.status}</strong></p>
<p data-testid="message">${o.message || ''}</p>
<p>PaymentIntent: <code data-testid="pi">${o.paymentIntent || ''}</code></p>${actions}`);
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(/^\/orders\/([\w-]+)(?:\/(pay|cancel|refund))?$/);
    if (u.pathname === '/health') return send(res, 200, 'ok');
    if (u.pathname === '/' && req.method === 'GET') {
      return send(res, 200, page('Demo checkout', `<p>Demo plan, $${(PRICE_CENTS / 100).toFixed(2)}</p>
<form method="post" action="/orders"><button type="submit" data-testid="start">Start checkout</button></form>`));
    }
    if (u.pathname === '/orders' && req.method === 'POST') {
      const id = 'ord_' + crypto.randomBytes(4).toString('hex');
      orders.set(id, { id, status: 'pending', amountCents: PRICE_CENTS });
      return redirect(res, `/orders/${id}`);
    }
    if (m) {
      const o = orders.get(m[1]);
      if (!o) return send(res, 404, page('Not found', ''));
      if (!m[2] && req.method === 'GET') return send(res, 200, orderPage(o));
      if (req.method !== 'POST') return send(res, 405, 'method');
      if (m[2] === 'cancel') {
        if (o.status === 'pending' || o.status === 'payment_failed') { o.status = 'cancelled'; o.message = 'Order cancelled before payment.'; }
        return redirect(res, `/orders/${o.id}`);
      }
      if (m[2] === 'pay') {
        const { card = '' } = await readForm(req);
        if (o.status !== 'pending' && o.status !== 'payment_failed') return redirect(res, `/orders/${o.id}`);
        const pm = TEST_CARDS[card.replace(/\s/g, '')];
        if (!pm) { o.status = 'payment_failed'; o.message = 'Unsupported test card.'; return redirect(res, `/orders/${o.id}`); }
        const r = await stripe('POST', '/v1/payment_intents', {
          amount: String(o.amountCents), currency: 'usd', payment_method: pm, confirm: 'true',
          'automatic_payment_methods[enabled]': 'true', 'automatic_payment_methods[allow_redirects]': 'never', 'metadata[order_id]': o.id,
        }, `pay-${o.id}-${Date.now()}`);
        if (r.status === 200 && r.json.status === 'succeeded') {
          o.status = 'paid'; o.paymentIntent = r.json.id; o.chargeId = r.json.latest_charge; o.message = 'Payment received.';
        } else {
          o.status = 'payment_failed'; o.paymentIntent = r.json?.error?.payment_intent?.id || '';
          o.message = 'Payment declined: ' + (r.json?.error?.decline_code || r.json?.error?.code || 'error');
        }
        return redirect(res, `/orders/${o.id}`);
      }
      if (m[2] === 'refund') {
        if (o.status !== 'paid') return redirect(res, `/orders/${o.id}`);
        const r = await stripe('POST', '/v1/refunds', { payment_intent: o.paymentIntent }, `refund-${o.id}`);
        if (r.status === 200 && ['succeeded', 'pending'].includes(r.json.status)) {
          o.refundId = r.json.id;
          if (DEFECT !== 'refund-keeps-paid') o.status = 'refunded'; // seeded defect skips this line
          o.message = 'Refund issued.';
        } else o.message = 'Refund failed.';
        return redirect(res, `/orders/${o.id}`);
      }
    }
    send(res, 404, page('Not found', ''));
  } catch (e) { send(res, 500, page('Error', `<pre>${String(e.message)}</pre>`)); }
});
server.listen(PORT, () => console.log(`demo app on :${PORT}, Stripe base ${STRIPE}${DEFECT ? ', DEFECT=' + DEFECT : ''}`));
