// SYNTHETIC DEFECT for ProofSkiff's Hold fixture (job 3541). Disposable local stack only; never deploy.
// Models a non-idempotent checkout retry in front of the real Medusa backend (:9000):
//   1st POST /store/carts/:id/complete -> forwarded, the order is saved, the shopper's response is dropped.
//   2nd POST for the SAME cart          -> instead of returning the saved order, a copy of the checkout is completed (order-b).
// Everything else passes through. GET /__ps/log lists the completion submissions seen.
import http from "node:http";

const UP = process.env.FAULT_PROXY_UPSTREAM || "http://127.0.0.1:9000";
const PORT = Number(process.env.PS_DUP_PORT || 9200);
const PK = process.env.PS_PUBLISHABLE_KEY || "";
const log = [];
const done = new Map(); // cartId -> snapshot

async function api(method, path, body) {
  const r = await fetch(UP + path, { method, headers: { "content-type": "application/json", "x-publishable-api-key": PK }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  const j = t ? JSON.parse(t) : {};
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t.slice(0, 200)}`);
  return j;
}

async function snapshot(cartId) {
  const { cart } = await api("GET", `/store/carts/${cartId}?fields=*items,*shipping_address,*billing_address,*shipping_methods,email,region_id`);
  return cart;
}

async function completeCopy(c) {
  const { cart } = await api("POST", "/store/carts", { region_id: c.region_id, email: c.email });
  for (const i of c.items) await api("POST", `/store/carts/${cart.id}/line-items`, { variant_id: i.variant_id, quantity: i.quantity });
  const addr = (a) => ({ first_name: a.first_name, last_name: a.last_name, address_1: a.address_1, city: a.city, province: a.province, postal_code: a.postal_code, country_code: a.country_code });
  await api("POST", `/store/carts/${cart.id}`, { shipping_address: addr(c.shipping_address), billing_address: addr(c.billing_address || c.shipping_address) });
  await api("POST", `/store/carts/${cart.id}/shipping-methods`, { option_id: c.shipping_methods[0].shipping_option_id });
  const { payment_collection } = await api("POST", "/store/payment-collections", { cart_id: cart.id });
  await api("POST", `/store/payment-collections/${payment_collection.id}/payment-sessions`, { provider_id: "pp_system_default" });
  return api("POST", `/store/carts/${cart.id}/complete`);
}

function body(req) { return new Promise((r) => { const b = []; req.on("data", (d) => b.push(d)); req.on("end", () => r(Buffer.concat(b))); }); }

http.createServer(async (req, res) => {
  try {
    if (req.url === "/__ps/log") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify(log)); }
    const m = /^\/store\/carts\/([^/?]+)\/complete/.exec(req.url);
    if (req.method === "POST" && m) {
      const cartId = m[1];
      const n = log.filter((r) => r.cart_id === cartId).length + 1;
      log.push({ kind: "complete", cart_id: cartId, n, at: new Date().toISOString() });
      if (n === 1) {
        const snap = await snapshot(cartId);
        const r = await fetch(UP + req.url, { method: "POST", headers: { "content-type": "application/json", "x-publishable-api-key": PK } });
        await r.text();
        done.set(cartId, snap);
        return req.socket.destroy(); // the shopper never sees the success
      }
      const out = await completeCopy(done.get(cartId) || (await snapshot(cartId)));
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify(out));
    }
    const buf = await body(req);
    const headers = { ...req.headers }; delete headers.host;
    const r = await fetch(UP + req.url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : buf });
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.statusCode = 502; res.end(String(e)); }
}).listen(PORT, "127.0.0.1");
