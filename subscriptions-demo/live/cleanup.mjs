// Deletes the test customers this demo created (tagged by DEMO_RUN_ID; deleting a customer cancels its subscriptions) and archives the demo prices/product.
const KEY = process.env.STRIPE_SECRET_KEY || '';
if (!KEY.startsWith('sk_test_')) { console.error('Refusing: not an sk_test_ key'); process.exit(2); }
const RUN = process.env.DEMO_RUN_ID, PRODUCT = process.env.PRODUCT;
if (!RUN) { console.error('DEMO_RUN_ID required'); process.exit(2); }
const api = async (m, p, params) => {
  const r = await fetch('https://api.stripe.com' + p + (m === 'GET' ? '?' + new URLSearchParams(params || {}) : ''), { method: m,
    headers: { Authorization: `Bearer ${KEY}`, ...(m === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: m === 'POST' ? new URLSearchParams(params || {}) : undefined });
  return r.json();
};
let n = 0, after;
for (;;) {
  const l = await api('GET', '/v1/customers', { limit: '100', ...(after ? { starting_after: after } : {}) });
  for (const c of l.data) if (c.metadata?.proofskiff_demo_run === RUN) { const d = await api('DELETE', '/v1/customers/' + c.id); if (d.deleted) n++; }
  if (!l.has_more) break; after = l.data.at(-1).id;
}
console.log(`deleted customers: ${n}`);
if (PRODUCT) {
  const ps = await api('GET', '/v1/prices', { product: PRODUCT, limit: '10' });
  for (const p of ps.data) await api('POST', '/v1/prices/' + p.id, { active: 'false' });
  const pr = await api('POST', '/v1/products/' + PRODUCT, { active: 'false' });
  console.log(`archived product ${PRODUCT}: active=${pr.active}`);
}
