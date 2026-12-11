// Minimal Stripe test-mode stand-in at the HTTP boundary for the subscription demo.
// Implements only: POST /v1/customers, POST /v1/subscriptions, GET /v1/subscriptions, GET /v1/subscriptions/:id,
// POST /v1/subscriptions/:id (change price), DELETE /v1/subscriptions/:id (cancel).
// NOT verified against real Stripe test mode in this demo (see README).
import http from 'node:http';
import crypto from 'node:crypto';
const PORT = Number(process.env.MOCK_PORT || 4201);
const id = (p) => p + '_' + crypto.randomBytes(8).toString('hex');
const customers = new Map(), subs = new Map();
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
const body = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => ok(Object.fromEntries(new URLSearchParams(d)))); });
const view = (s) => ({ id: s.id, object: 'subscription', customer: s.customer, status: s.status,
  items: { object: 'list', data: [{ id: s.itemId, price: { id: s.price } }] }, canceled_at: s.canceled_at || null });

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__reset') { customers.clear(); subs.clear(); return json(res, 200, {}); }
  if (!/^Bearer sk_test_/.test(req.headers.authorization || '')) return json(res, 401, { error: { message: 'Invalid API Key (test keys only)' } });
  const p = req.method === 'POST' ? await body(req) : Object.fromEntries(u.searchParams);
  const m = u.pathname.match(/^\/v1\/subscriptions\/([\w]+)$/);

  if (req.method === 'POST' && u.pathname === '/v1/customers') {
    const c = { id: id('cus'), object: 'customer', email: p.email || null }; customers.set(c.id, c); return json(res, 200, c);
  }
  if (req.method === 'POST' && u.pathname === '/v1/subscriptions') {
    if (!customers.has(p.customer)) return json(res, 400, { error: { message: 'No such customer' } });
    const s = { id: id('sub'), customer: p.customer, status: 'active', price: p['items[0][price]'], itemId: id('si') };
    subs.set(s.id, s); return json(res, 200, view(s));
  }
  if (req.method === 'GET' && u.pathname === '/v1/subscriptions') {
    // Like Stripe, the default list hides canceled subscriptions; status=all shows them.
    const data = [...subs.values()].filter((s) => (!p.customer || s.customer === p.customer) && (p.status === 'all' || s.status !== 'canceled'));
    return json(res, 200, { object: 'list', data: data.map(view) });
  }
  if (m && req.method === 'GET') { const s = subs.get(m[1]); return s ? json(res, 200, view(s)) : json(res, 404, { error: { message: 'No such subscription' } }); }
  if (m && req.method === 'POST') {
    const s = subs.get(m[1]); if (!s) return json(res, 404, { error: { message: 'No such subscription' } });
    if (s.status === 'canceled') return json(res, 400, { error: { message: 'A canceled subscription can only update its metadata.' } });
    if (p['items[0][price]']) s.price = p['items[0][price]'];
    return json(res, 200, view(s));
  }
  if (m && req.method === 'DELETE') {
    const s = subs.get(m[1]); if (!s) return json(res, 404, { error: { message: 'No such subscription' } });
    s.status = 'canceled'; s.canceled_at = Date.now(); return json(res, 200, view(s));
  }
  json(res, 404, { error: { message: 'mock: not implemented ' + req.method + ' ' + u.pathname } });
}).listen(PORT, () => console.log(`mock Stripe (subscriptions) on :${PORT}`));
