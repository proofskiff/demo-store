/**
 * Job 645: one continuous synthetic journey, cart -> test-payment confirmation -> saved order,
 * with a criterion checked at every step (AC1-AC8) and one exception path (AC9 + twin).
 * Uses only the harness's shared helpers and the manual (no-money) payment provider.
 * Per-step timings are attached to the test as step-timings.json.
 */
import { customerTest as test, expect } from "../support/fixtures";
import { COUNTRY, PRODUCT } from "../support/env";
import { expectOrderConfirmed, expectOrderInHistory, expectOrderTotal, expectProductInCart } from "../support/checks";
import { field, findAndAddProduct, openCart } from "../support/flows";
import { deleteFault, expectFaultServed, registerFault, type FaultSpec } from "../support/faults";
import { expectCheckRejects, recordTwinProof } from "../support/twin";

type Timing = { ac: string; step: string; ms: number };

async function timed<T>(timings: Timing[], ac: string, step: string, fn: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  try {
    return await fn();
  } finally {
    timings.push({ ac, step, ms: Date.now() - t0 });
  }
}

async function fillAddress(page: import("@playwright/test").Page, c: { firstName: string; lastName: string; email: string }) {
  await field(page, "First name").fill(c.firstName);
  await field(page, "Last name").fill(c.lastName);
  await field(page, "Address").first().fill("1 Demo Street");
  await field(page, "Postal code").fill("78701");
  await field(page, "City").fill("Austin");
  await field(page, "State / Province").fill("TX");
  const email = field(page, "Email");
  if (await email.isEditable()) await email.fill(c.email);
}

test.describe("Job 645: checkout journey with per-step criteria", () => {
  test("AC1-AC8: cart to test-payment confirmation to saved order, with AC9 empty-address exception", async ({ page, customer }, testInfo) => {
    const timings: Timing[] = [];
    const t0 = Date.now();

    await timed(timings, "AC1", "find product and add to cart", async () => {
      await findAndAddProduct(page);
      await openCart(page);
    });
    // AC1: cart has exactly one line, qty 1, $100.00; summary total $100.00.
    await expectProductInCart(page, { title: PRODUCT.title, lineTotal: PRODUCT.price });
    await expectOrderTotal(page, PRODUCT.price);

    await timed(timings, "AC2", "go to checkout", async () => {
      await page.getByRole("link", { name: "Go to checkout", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Shipping Address", exact: true, level: 2 })).toBeVisible();
    });
    // AC2: checkout opens on the address step, with the same $100.00 total and no later step yet usable.
    await expectOrderTotal(page, PRODUCT.price);
    await expect(page.getByRole("button", { name: "Continue to delivery", exact: true })).toBeVisible();

    // AC9 (exception path): with required fields empty, the address step does not advance.
    await timed(timings, "AC9", "empty address is refused", async () => {
      await page.getByRole("button", { name: "Continue to delivery", exact: true }).click();
      await expect(page.getByRole("radio", { name: /^Free Shipping\b/ })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Continue to delivery", exact: true })).toBeVisible();
    });

    await timed(timings, "AC3", "valid address to delivery", async () => {
      await fillAddress(page, customer);
      await page.getByRole("button", { name: "Continue to delivery", exact: true }).click();
      await expect(page.getByRole("radio", { name: /^Free Shipping\b/ })).toBeVisible();
    });
    // AC3: the entered address is kept (shown in the collapsed address summary).
    await expect(page.getByText("1 Demo Street", { exact: false }).first()).toBeVisible();
    await expect(page.getByText(/Austin/).first()).toBeVisible();

    await timed(timings, "AC4", "choose free shipping", async () => {
      await page.getByRole("radio", { name: /^Free Shipping\b/ }).click();
      await page.getByRole("button", { name: "Continue to payment", exact: true }).click();
      await expect(page.getByRole("radio", { name: /^Manual Payment\b/ })).toBeVisible();
    });
    // AC4: shipping is free and the total is still $100.00.
    await expect(page.getByText(/^Shipping\s*\$0\.00$|^Shipping\s*Free$/i).filter({ visible: true })).toBeVisible();
    await expectOrderTotal(page, PRODUCT.price);

    await timed(timings, "AC5", "choose manual test payment", async () => {
      await page.getByRole("radio", { name: /^Manual Payment\b/ }).click();
      await page.getByRole("button", { name: "Continue to review", exact: true }).click();
      await expect(page.getByRole("button", { name: "Place order", exact: true })).toBeVisible();
    });
    // AC5: review step shows the order total unchanged before placing.
    await expectOrderTotal(page, PRODUCT.price);

    await timed(timings, "AC6", "place order", async () => {
      await page.getByRole("button", { name: "Place order", exact: true }).click();
      await page.waitForURL(/\/order\/[^/]+\/confirmed/, { timeout: 30_000 });
    });
    // AC6 + AC7: confirmation message, order number, $100.00 total.
    const orderNumber = await expectOrderConfirmed(page, { total: PRODUCT.price });
    expect(orderNumber).toBeGreaterThan(0);

    await timed(timings, "AC8", "order saved in account history", async () => {
      await page.goto(`/${COUNTRY}/account/orders`);
      await expectOrderInHistory(page, orderNumber);
    });
    await page.screenshot({ path: testInfo.outputPath("final-state.png"), fullPage: true });

    await testInfo.attach("step-timings.json", {
      contentType: "application/json",
      body: JSON.stringify({ orderNumber, total_ms: Date.now() - t0, steps: timings }, null, 2),
    });
  });

  test("twin (exception): a served wrong order total ($99.00) makes the confirmation check reject (AC7)", async ({ page, customer }, testInfo) => {
    await findAndAddProduct(page);
    await openCart(page);
    const fault: FaultSpec = { customerId: customer.id, path: "order.total", value: 99, method: "GET", urlIncludes: "/store/orders/", note: "J645 twin" };
    const id = await registerFault(fault);
    try {
      await page.getByRole("link", { name: "Go to checkout", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Shipping Address", exact: true, level: 2 })).toBeVisible();
      await fillAddress(page, customer);
      await page.getByRole("button", { name: "Continue to delivery", exact: true }).click();
      await page.getByRole("radio", { name: /^Free Shipping\b/ }).click();
      await page.getByRole("button", { name: "Continue to payment", exact: true }).click();
      await page.getByRole("radio", { name: /^Manual Payment\b/ }).click();
      await page.getByRole("button", { name: "Continue to review", exact: true }).click();
      await page.getByRole("button", { name: "Place order", exact: true }).click();
      await page.waitForURL(/\/order\/[^/]+\/confirmed/, { timeout: 30_000 });
      const { received, rejection } = await expectCheckRejects(() => expectOrderConfirmed(page, { total: PRODUCT.price }), /^Total\s*\$99\.00$/);
      const served = await expectFaultServed(id);
      await recordTwinProof(testInfo, { journey: "06-checkout-step-criteria", check: "expectOrderConfirmed(page, { total: '$100.00' })", fault, served, received, rejection });
    } finally {
      await deleteFault(id);
    }
  });
});
