/**
 * Self-test for the CI strict-mode collision (run 48219978034): after a
 * client-side navigation, Next.js's route announcer copies the confirmation
 * h1 into a role=alert live region. A substring getByText then matches two
 * elements. Static page via setContent: no stack needed.
 */
import { test, expect } from "@playwright/test";
import { expectOrderConfirmed } from "../support/checks";

// Same shape as the storefront's order-confirmed page, plus the announcer
// exactly as CI saw it (Next renders it 1px and clipped, which Playwright
// still counts as visible).
const CONFIRMED_WITH_ANNOUNCER = `
  <h1><span>Thank you!</span><span>Your order was placed successfully.</span></h1>
  <p>Order number: <span>42</span></p>
  <div><div><span>Subtotal</span><span>$100.00</span></div><div><span>Total</span><span>$100.00</span></div></div>
  <div role="alert" aria-live="assertive" id="__next-route-announcer__"
       style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0">Thank you!
Your order was placed successfully.</div>`;

test.describe("route announcer collision", () => {
  test.beforeEach(async ({ page }) => {
    await page.setContent(CONFIRMED_WITH_ANNOUNCER);
    // Guard: the page really contains the announcer with the sentence.
    await expect(page.getByRole("alert")).toContainText("Your order was placed successfully.");
  });

  test("fixed expectOrderConfirmed passes with the announcer present", async ({ page }) => {
    expect(await expectOrderConfirmed(page, { total: "$100.00" })).toBe(42);
  });

  test("old substring locator throws a strict-mode violation on the same page", async ({ page }) => {
    const old = page.getByText("Your order was placed successfully.");
    await expect(old).toHaveCount(2);
    const error = await expect(old).toBeVisible().then(() => null, (e: Error) => e);
    expect(error, "the old locator must fail on this page").not.toBeNull();
    expect(error!.message).toMatch(/strict mode violation: getByText\('Your order was placed successfully\.'\) resolved to 2 elements/);
    expect(error!.message).toContain("__next-route-announcer__");
  });
});
