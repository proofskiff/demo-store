import { test, expect } from '@playwright/test';

test('submitting the same checkout twice saves one order and one test payment', async ({ page, request }) => {
  await page.goto('/checkout');
  await page.getByLabel('Email').fill('buyer@example.test');
  // Same form, same token, posted twice concurrently (a double-click that beats navigation).
  const statuses = await page.evaluate(async () => {
    const f = document.getElementById('checkout');
    const body = new URLSearchParams(new FormData(f));
    const post = () => fetch('/checkout', { method: 'POST', body }).then(r => r.status);
    return Promise.all([post(), post()]);
  });
  expect(statuses).toEqual([200, 200]);
  await page.waitForTimeout(300); // let the superseded request land at the server
  const state = await (await request.get('/api/state')).json();
  expect(state.orders).toHaveLength(1);
  expect(state.payments).toHaveLength(1);
  expect(state.payments[0].mode).toBe('test');
});
