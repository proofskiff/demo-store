// One-off fidelity check of the mock: the same calls against real Stripe TEST mode. Needs STRIPE_SECRET_KEY (sk_test_...).
// Prints only statuses, never the key. Creates test-mode objects only.
const KEY = process.env.STRIPE_SECRET_KEY;
if (!KEY?.startsWith('sk_test_')) { console.error('refusing: needs an sk_test_ key'); process.exit(2); }
const call = async (m, p, params = {}) => {
  const q = new URLSearchParams(params);
  const r = await fetch('https://api.stripe.com' + p + (m === 'GET' ? '?' + q : ''), { method: m, headers: { Authorization: `Bearer ${KEY}`, ...(m === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: m === 'POST' ? q : undefined });
  return { s: r.status, j: await r.json() };
};
const mk = (pm) => call('POST', '/v1/payment_intents', { amount: '4900', currency: 'usd', payment_method: pm, confirm: 'true', 'automatic_payment_methods[enabled]': 'true', 'automatic_payment_methods[allow_redirects]': 'never' });
const ok = await mk('pm_card_visa');
console.log('visa:', ok.s, ok.j.status, 'latest_charge' in ok.j, ok.j.error?.message);
const ch = await call('GET', '/v1/charges', { payment_intent: ok.j.id });
console.log('charges for PI:', ch.j.data.length, ch.j.data[0]?.status);
const rf = await call('POST', '/v1/refunds', { payment_intent: ok.j.id });
console.log("refund:", rf.s, rf.j.status, rf.j.amount, rf.j.error?.message);
const rl = await call('GET', '/v1/refunds', { payment_intent: ok.j.id });
console.log('refunds for PI:', rl.j.data.length);
const ch2 = await call('GET', '/v1/charges', { payment_intent: ok.j.id });
console.log('charge after refund: refunded=', ch2.j.data[0]?.refunded, 'amount_refunded=', ch2.j.data[0]?.amount_refunded);
const dec = await mk('pm_card_chargeDeclined');
console.log('decline:', dec.s, dec.j.error?.code, dec.j.error?.decline_code);
