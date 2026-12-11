// Minimal Stripe test-mode stand-in at the HTTP boundary. Implements only what the demo calls:
// POST /v1/payment_intents (confirm), GET /v1/charges, POST /v1/refunds, GET /v1/refunds.
// Behaviour for pm_card_visa / pm_card_chargeDeclined follows Stripe's documented test tokens.
// scripts/live-smoke.mjs checks the same calls against real Stripe test mode when a test key is available.
import http from 'node:http';
import crypto from 'node:crypto';
const PORT = Number(process.env.MOCK_PORT || 4101);
const id = (p) => p + '_' + crypto.randomBytes(8).toString('hex');
const pis = new Map(), charges = [], refunds = [], idem = new Map();
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
const body = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => ok(Object.fromEntries(new URLSearchParams(d)))); });

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__reset') { pis.clear(); charges.length = 0; refunds.length = 0; idem.clear(); return json(res, 200, {}); }
  if (!/^Bearer sk_test_/.test(req.headers.authorization || '')) return json(res, 401, { error: { type: 'invalid_request_error', message: 'Invalid API Key (test keys only)' } });
  const p = req.method === 'POST' ? await body(req) : Object.fromEntries(u.searchParams);
  const key = req.headers['idempotency-key'];
  if (req.method === 'POST' && key && idem.has(key)) return json(res, idem.get(key).code, idem.get(key).obj);
  const done = (code, obj) => { if (key) idem.set(key, { code, obj }); json(res, code, obj); };

  if (req.method === 'POST' && u.pathname === '/v1/payment_intents') {
    const pi = { id: id('pi'), object: 'payment_intent', amount: Number(p.amount), currency: p.currency, metadata: { order_id: p['metadata[order_id]'] }, latest_charge: null, status: 'requires_payment_method' };
    pis.set(pi.id, pi);
    if (p.payment_method === 'pm_card_visa') {
      const ch = { id: id('ch'), object: 'charge', payment_intent: pi.id, amount: pi.amount, status: 'succeeded', refunded: false, amount_refunded: 0 };
      charges.push(ch); pi.status = 'succeeded'; pi.latest_charge = ch.id; return done(200, pi);
    }
    if (p.payment_method === 'pm_card_chargeDeclined') {
      const ch = { id: id('ch'), object: 'charge', payment_intent: pi.id, amount: pi.amount, status: 'failed', refunded: false, amount_refunded: 0 };
      charges.push(ch); pi.latest_charge = ch.id;
      return done(402, { error: { type: 'card_error', code: 'card_declined', decline_code: 'generic_decline', message: 'Your card was declined.', payment_intent: pi } });
    }
    return done(400, { error: { type: 'invalid_request_error', message: 'No such PaymentMethod' } });
  }
  if (req.method === 'GET' && u.pathname === '/v1/charges') {
    const data = charges.filter((c) => !p.payment_intent || c.payment_intent === p.payment_intent);
    return json(res, 200, { object: 'list', data });
  }
  if (req.method === 'POST' && u.pathname === '/v1/refunds') {
    const ch = charges.find((c) => c.payment_intent === p.payment_intent && c.status === 'succeeded');
    if (!ch) return done(400, { error: { type: 'invalid_request_error', message: 'No charge to refund' } });
    if (ch.refunded) return done(400, { error: { type: 'invalid_request_error', code: 'charge_already_refunded', message: 'Charge already refunded' } });
    const rf = { id: id('re'), object: 'refund', payment_intent: p.payment_intent, charge: ch.id, amount: ch.amount, status: 'succeeded' };
    refunds.push(rf); ch.refunded = true; ch.amount_refunded = ch.amount; return done(200, rf);
  }
  if (req.method === 'GET' && u.pathname === '/v1/refunds') {
    return json(res, 200, { object: 'list', data: refunds.filter((r) => !p.payment_intent || r.payment_intent === p.payment_intent) });
  }
  json(res, 404, { error: { message: 'mock: not implemented ' + u.pathname } });
}).listen(PORT, () => console.log(`mock Stripe on :${PORT}`));
