import { test, expect } from '@playwright/test';

test('submitting the same checkout twice saves one order and one test payment', async ({ page, request }) => {
  await page.goto('/checkout');
  await page.getByLabel('Email').fill('buyer@example.test');
  // Two submits of the same form (same token) in the same tick: a double-click.
  await page.evaluate(() => {
    const f = document.getElementById('checkout');
    f.requestSubmit(); f.requestSubmit();
  });
  await expect(page.locator('#confirmed')).toBeVisible();
  await page.waitForTimeout(300); // let the superseded request land at the server
  const state = await (await request.get('/api/state')).json();
  expect(state.orders).toHaveLength(1);
  expect(state.payments).toHaveLength(1);
  expect(state.payments[0].mode).toBe('test');
});
