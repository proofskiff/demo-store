// Real Stripe TEST mode only. Creates (or reuses) a product with a $0 and a $49/month price. Prints PRICE_FREE=... PRICE_PRO=...
const KEY = process.env.STRIPE_SECRET_KEY || '';
if (!KEY.startsWith('sk_test_')) { console.error('Refusing: not an sk_test_ key'); process.exit(2); }
const api = async (m, p, params) => {
  const r = await fetch('https://api.stripe.com' + p + (m === 'GET' ? '?' + new URLSearchParams(params || {}) : ''), { method: m,
    headers: { Authorization: `Bearer ${KEY}`, ...(m === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: m === 'POST' ? new URLSearchParams(params || {}) : undefined });
  const j = await r.json(); if (!r.ok) throw new Error(`${m} ${p}: ${j.error?.message}`); return j;
};
const prod = await api('POST', '/v1/products', { name: 'ProofSkiff synthetic subscription demo', 'metadata[proofskiff_demo]': '1' });
const free = await api('POST', '/v1/prices', { product: prod.id, currency: 'usd', unit_amount: '0', 'recurring[interval]': 'month', nickname: 'demo-free' });
const pro = await api('POST', '/v1/prices', { product: prod.id, currency: 'usd', unit_amount: '4900', 'recurring[interval]': 'month', nickname: 'demo-pro' });
console.log(`PRODUCT=${prod.id}\nPRICE_FREE=${free.id}\nPRICE_PRO=${pro.id}`);
