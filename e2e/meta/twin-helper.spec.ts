/**
 * Self-test of expectCheckRejects(): a twin must FAIL unless the check fails
 * with an assertion error that names the wrong value. Uses a static page via
 * setContent: this tests the helper, not the storefront.
 */
import { test, expect, type Page } from "@playwright/test";
import { expectCheckRejects } from "../support/twin";
import { expectOrderTotal } from "../support/checks";

const totals = (amount: string) => `<div><div><span>Subtotal</span><span>$100.00</span></div><div><span>Total</span><span>${amount}</span></div></div>`;
const fast = (page: Page) => page.setDefaultTimeout(1000);

test.describe("twin helper self-test", () => {

  test("accepts: assertion error naming the wrong value", async ({ page }) => {
    await page.setContent(totals("$99.00"));
    const msg = await expectCheckRejects(() => expectOrderTotal(page, "$90.00"), /\$99\.00/);
    expect(msg).toContain('Received string:  "Total$99.00"');
  });

  test("rejects: the check passes", async ({ page }) => {
    await page.setContent(totals("$90.00"));
    await expect(expectCheckRejects(() => expectOrderTotal(page, "$90.00"), /\$99\.00/)).rejects.toThrow(/check PASSED/);
  });

  test("rejects: wrong value not named", async ({ page }) => {
    await page.setContent(totals("$95.00"));
    await expect(expectCheckRejects(() => expectOrderTotal(page, "$90.00"), /\$99\.00/)).rejects.toThrow(/does not name the wrong value/);
  });

  test("rejects: element missing", async ({ page }) => {
    await page.setContent("<p>nothing here</p>");
    await expect(expectCheckRejects(() => expectOrderTotal(page, "$90.00"), /\$99\.00/)).rejects.toThrow(/element was missing/);
  });

  test("rejects: navigation / non-assertion error", async ({ page }) => {
    fast(page);
    await expect(
      expectCheckRejects(async () => {
        await page.goto("http://127.0.0.1:1/unreachable");
      }, /\$99\.00/)
    ).rejects.toThrow(/not with an assertion error/);
  });

  test("rejects: action timeout", async ({ page }) => {
    fast(page);
    await page.setContent(totals("$99.00"));
    await expect(
      expectCheckRejects(() => page.getByRole("button", { name: "$99.00" }).click(), /\$99\.00/)
    ).rejects.toThrow(/not with an assertion error/);
  });
});
