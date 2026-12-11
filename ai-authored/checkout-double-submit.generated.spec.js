import { test, expect } from '@playwright/test';

test('submitting the same checkout twice concurrently saves one order and one test payment', async ({ page, request }) => {
  const before = await (await request.get('/api/state')).json();

  await page.goto('/checkout');
  await page.getByLabel('Email').fill('buyer@example.com');
  const token = await page.locator('input[name="token"]').inputValue();
  expect(token).toBeTruthy();

  // Fire two identical submissions of the same form (same token) at the same time.
  const results = await page.evaluate(async () => {
    const form = document.querySelector('#checkout');
    const body = () => new URLSearchParams(new FormData(form)).toString();
    const submit = () =>
      fetch(form.action, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: body(),
      }).then(async (r) => ({ status: r.status, text: await r.text() }));
    return Promise.all([submit(), submit()]);
  });

  expect(results).toHaveLength(2);
  for (const r of results) {
    expect(r.status).toBe(200);
    expect(r.text).toContain('confirmed');
  }
  // Both submissions should resolve to the same order.
  const ids = results.map((r) => r.text.match(/Order (\d+) confirmed/)?.[1]);
  expect(ids[0]).toBeTruthy();
  expect(ids[0]).toBe(ids[1]);

  const after = await (await request.get('/api/state')).json();

  const ordersForToken = after.orders.filter((o) => o.token === token);
  expect(ordersForToken).toHaveLength(1);
  expect(ordersForToken[0].email).toBe('buyer@example.com');
  expect(ordersForToken[0].total_cents).toBe(2000);
  expect(String(ordersForToken[0].id)).toBe(ids[0]);

  const paymentsForOrder = after.payments.filter((p) => p.order_id === ordersForToken[0].id);
  expect(paymentsForOrder).toHaveLength(1);
  expect(paymentsForOrder[0].mode).toBe('test');
  expect(paymentsForOrder[0].amount_cents).toBe(2000);

  // Overall deltas: exactly one new order and one new payment.
  expect(after.orders.length - before.orders.length).toBe(1);
  expect(after.payments.length - before.payments.length).toBe(1);
});