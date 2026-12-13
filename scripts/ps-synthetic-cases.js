// Synthetic only: in-memory order store, no network, no real payment.
const fs = require('fs');
const sha = process.env.HEAD_SHA;
const orders = []; // synthetic order table keyed by logical payment
function submit(paymentKey, suppressResponse) {
  // Faulty retry behaviour on purpose: no idempotency check on retry.
  orders.push({ id: 'order-' + String.fromCharCode(97 + orders.length), paymentKey });
  if (suppressResponse) throw new Error('response lost');
}
const key = 'synthetic-pay-1';
try { submit(key, true); } catch (e) {}
const before = orders.filter(o => o.paymentKey === key).map(o => o.id);
submit(key, false); // shopper retries
const after = orders.filter(o => o.paymentKey === key).map(o => o.id);
const t1 = { case_id: 'T1', expected: 1, observed: after.length, outcome: after.length === 1 ? 'passed' : 'failed', orders_before: before, orders_after: after };
const lines = [5000, 5000], tax = 800;
const total = lines.reduce((a, b) => a + b, 0) + tax;
const t2 = { case_id: 'T2', expected: 10800, observed: total, outcome: total === 10800 ? 'passed' : 'failed' };
const manifest = { kind: 'ps-seal-manifest', synthetic: true, tested_sha: sha, run_id: process.env.RUN_ID, run_attempt: process.env.RUN_ATTEMPT, case_results: [t1, t2] };
fs.mkdirSync('evidence', { recursive: true });
fs.writeFileSync('evidence/ps-seal-manifest.json', JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest));
process.exit(manifest.case_results.some(c => c.outcome !== 'passed') ? 1 : 0);
