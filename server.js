// Synthetic checkout. No real payments: "payments" rows are test records.
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const db = new DatabaseSync(process.env.DB_PATH || ':memory:');
db.exec(`CREATE TABLE orders(id INTEGER PRIMARY KEY, token TEXT UNIQUE, email TEXT, total_cents INTEGER);
CREATE TABLE payments(id INTEGER PRIMARY KEY, order_id INTEGER, amount_cents INTEGER, mode TEXT);`);

const page = (token) => `<!doctype html><title>Checkout</title>
<form id="checkout" method="post" action="/checkout">
<input type="hidden" name="token" value="${token}">
<label>Email <input name="email" type="email" required></label>
<p>1 x Test Widget: $20.00</p>
<button type="submit">Place order</button></form>`;

function place(token, email) {
  const t = db.prepare('SELECT id FROM orders WHERE token=?').get(token); // idempotency
  if (t) return t.id;
  const r = db.prepare('INSERT INTO orders(token,email,total_cents) VALUES(?,?,2000)').run(token, email);
  db.prepare("INSERT INTO payments(order_id,amount_cents,mode) VALUES(?,2000,'test')").run(r.lastInsertRowid);
  return Number(r.lastInsertRowid);
}

http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/checkout') return res.end(page(randomUUID()));
  if (req.method === 'GET' && req.url === '/api/state') {
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({
      orders: db.prepare('SELECT * FROM orders').all(),
      payments: db.prepare('SELECT * FROM payments').all() }));
  }
  if (req.method === 'POST' && req.url === '/checkout') {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      const p = new URLSearchParams(b);
      const id = place(p.get('token'), p.get('email'));
      res.end(`<h1 id="confirmed">Order ${id} confirmed</h1>`);
    }); return;
  }
  res.statusCode = 404; res.end();
}).listen(process.env.PORT || 3000);
