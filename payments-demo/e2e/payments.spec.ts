import { test, expect, type Page } from '@playwright/test';

// Stripe is read through the same HTTP API the app uses (mock in CI, real test mode with STRIPE_API_BASE unset).
const STRIPE = process.env.STRIPE_API_BASE || 'http://127.0.0.1:4101';
const KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_mock';
async function stripeList(path: string, pi: string): Promise<any[]> {
  const r = await fetch(`${STRIPE}${path}?payment_intent=${pi}`, { headers: { Authorization: `Bearer ${KEY}` } });
  return (await r.json()).data;
}
const status = (page: Page) => page.getByTestId('status');
async function startOrder(page: Page) {
  await page.goto('/');
  await page.getByTestId('start').click();
  await expect(status(page)).toHaveText('pending');
}
async function pay(page: Page, card: string) {
  await page.getByTestId('card').fill(card);
  await page.getByTestId('pay').click();
}

test('success: card 4242 marks the order paid with exactly one succeeded charge', async ({ page }) => {
  await startOrder(page);
  await pay(page, '4242 4242 4242 4242');
  await expect(status(page)).toHaveText('paid');
  const pi = (await page.getByTestId('pi').textContent())!;
  const charges = await stripeList('/v1/charges', pi);
  expect(charges).toHaveLength(1);
  expect(charges[0]).toMatchObject({ status: 'succeeded', amount: 4900 });
  expect(await stripeList('/v1/refunds', pi)).toHaveLength(0);
});

test('decline: card 4000 0000 0000 0002 leaves the order unpaid with one failed charge', async ({ page }) => {
  await startOrder(page);
  await pay(page, '4000 0000 0000 0002');
  await expect(status(page)).toHaveText('payment_failed');
  await expect(page.getByTestId('message')).toContainText('declined');
  const pi = (await page.getByTestId('pi').textContent())!;
  const charges = await stripeList('/v1/charges', pi);
  expect(charges).toHaveLength(1);
  expect(charges[0].status).toBe('failed');
  expect(charges.filter((c) => c.status === 'succeeded')).toHaveLength(0);
  expect(await stripeList('/v1/refunds', pi)).toHaveLength(0);
});

test('cancel: cancelling before confirming creates no charge and no payment intent', async ({ page }) => {
  await startOrder(page);
  await page.getByTestId('cancel').click();
  await expect(status(page)).toHaveText('cancelled');
  await expect(page.getByTestId('pi')).toHaveText('');
  await expect(page.getByTestId('pay')).toHaveCount(0); // cannot pay a cancelled order
  const all = await (await fetch(`${STRIPE}/v1/charges`, { headers: { Authorization: `Bearer ${KEY}` } })).json();
  // Other tests in this run may have created charges, so assert none belongs to this order.
  const orderId = page.url().split('/').pop()!;
  expect(JSON.stringify(all.data)).not.toContain(orderId);
});

test('refund: full refund marks the order refunded with exactly one refund of the full amount', async ({ page }) => {
  await startOrder(page);
  await pay(page, '4242424242424242');
  await expect(status(page)).toHaveText('paid');
  const pi = (await page.getByTestId('pi').textContent())!;
  await page.getByTestId('refund').click();
  await expect(status(page)).toHaveText('refunded');
  const refunds = await stripeList('/v1/refunds', pi);
  expect(refunds).toHaveLength(1);
  expect(refunds[0]).toMatchObject({ amount: 4900, status: 'succeeded' });
  const charges = await stripeList('/v1/charges', pi);
  expect(charges).toHaveLength(1);
  expect(charges[0]).toMatchObject({ refunded: true, amount_refunded: 4900 });
});
