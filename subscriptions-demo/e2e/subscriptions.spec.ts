import { test, expect, type Page } from '@playwright/test';

// Stripe is read through the same HTTP API the app uses (mock Stripe in this demo).
const STRIPE = 'http://127.0.0.1:4201';
const KEY = 'sk_test_mock';
async function subs(customer: string): Promise<any[]> {
  const r = await fetch(`${STRIPE}/v1/subscriptions?customer=${customer}&status=all`, { headers: { Authorization: `Bearer ${KEY}` } });
  return (await r.json()).data;
}
// The customer id is not shown in the UI, so find the account's subscription through the page's sub id.
async function records(page: Page): Promise<any[]> {
  const subId = (await page.getByTestId('sub').textContent())!;
  const r = await fetch(`${STRIPE}/v1/subscriptions?status=all`, { headers: { Authorization: `Bearer ${KEY}` } });
  const all = (await r.json()).data as any[];
  const mine = all.find((s) => s.id === subId);
  return mine ? subs(mine.customer) : [];
}
const plan = (p: Page) => p.getByTestId('plan');
async function signup(page: Page) {
  await page.goto('/');
  await page.getByTestId('signup').click();
  await expect(plan(page)).toHaveText('free');
  await expect(page.getByTestId('feature-locked')).toBeVisible();
}
const gateStatus = async (page: Page) => (await page.request.get(page.url() + '/export')).status();

test('signup: Free plan, feature locked, exactly one $0 subscription', async ({ page }) => {
  await signup(page);
  expect(await gateStatus(page)).toBe(403);
  const r = await records(page);
  expect(r).toHaveLength(1);
  expect(r[0]).toMatchObject({ status: 'active' });
  expect(r[0].items.data[0].price.id).toBe('price_free');
});

test('upgrade Free to Pro unlocks the feature and keeps exactly one subscription', async ({ page }) => {
  await signup(page);
  await page.getByTestId('upgrade').click();
  await expect(plan(page)).toHaveText('pro');
  await expect(page.getByTestId('feature-unlocked')).toBeVisible();
  expect(await gateStatus(page)).toBe(200);
  const r = await records(page);
  expect(r).toHaveLength(1);
  expect(r[0]).toMatchObject({ status: 'active' });
  expect(r[0].items.data[0].price.id).toBe('price_pro');
});

test('downgrade Pro to Free relocks the feature immediately and keeps exactly one subscription', async ({ page }) => {
  await signup(page);
  await page.getByTestId('upgrade').click();
  await expect(plan(page)).toHaveText('pro');
  await page.getByTestId('downgrade').click();
  await expect(plan(page)).toHaveText('free');
  await expect(page.getByTestId('feature-locked')).toBeVisible();
  expect(await gateStatus(page)).toBe(403); // server-side gate, not just the UI
  const r = await records(page);
  expect(r).toHaveLength(1);
  expect(r[0]).toMatchObject({ status: 'active' });
  expect(r[0].items.data[0].price.id).toBe('price_free');
});

test('cancel removes paid access immediately and leaves exactly one (canceled) subscription', async ({ page }) => {
  await signup(page);
  await page.getByTestId('upgrade').click();
  await expect(plan(page)).toHaveText('pro');
  await page.getByTestId('cancel').click();
  await expect(plan(page)).toHaveText('none');
  await expect(page.getByTestId('feature-locked')).toBeVisible();
  expect(await gateStatus(page)).toBe(403);
  await expect(page.getByTestId('upgrade')).toHaveCount(0);
  const r = await records(page);
  expect(r).toHaveLength(1);
  expect(r[0].status).toBe('canceled');
});
