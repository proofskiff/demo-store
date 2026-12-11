/**
 * Self-test of expectCheckRejects(): a twin must FAIL unless the check fails
 * with an assertion error whose RECEIVED value (matcherResult.actual) is the
 * wrong value. Uses static pages via setContent: this tests the helper, not
 * the storefront.
 */
import { test, expect, type Page } from "@playwright/test";
import { expectCheckRejects } from "../support/twin";
import { expectOrderInHistory, expectOrderTotal } from "../support/checks";
import { orderListDroppedTarget } from "../support/received";

const totals = (amount: string) => `<div><div><span>Subtotal</span><span>$100.00</span></div><div><span>Total</span><span>${amount}</span></div></div>`;
const orders = (...numbers: number[]) => `<h1>Orders</h1><ul>${numbers.map((n) => `<li><p>#${n}</p><p>$100.00</p></li>`).join("")}</ul>`;
const fast = (page: Page) => page.setDefaultTimeout(1000);

// Journey 5 shape: control order #8 placed just before target order #9.
const J5 = { control: 8, target: 9 };

test.describe("twin helper self-test", () => {

  test("accepts: assertion error whose received value is the wrong value", async ({ page }) => {
    await page.setContent(totals("$99.00"));
    const { received, rejection } = await expectCheckRejects(() => expectOrderTotal(page, "$90.00"), /\$99\.00/);
    expect(received).toBe("Total$99.00");
    expect(rejection).toContain('Received string:  "Total$99.00"');
  });

  test("rejects: the check passes", async ({ page }) => {
    await page.setContent(totals("$90.00"));
    await expect(expectCheckRejects(() => expectOrderTotal(page, "$90.00"), /\$99\.00/)).rejects.toThrow(/TWIN FAILED: the check PASSED/);
  });

  test("rejects: received value is not the wrong value", async ({ page }) => {
    await page.setContent(totals("$95.00"));
    await expect(expectCheckRejects(() => expectOrderTotal(page, "$90.00"), /\$99\.00/)).rejects.toThrow(/TWIN FAILED: the received value "Total\$95\.00" is not the wrong value/);
  });

  test("rejects: element missing", async ({ page }) => {
    await page.setContent("<p>nothing here</p>");
    await expect(expectCheckRejects(() => expectOrderTotal(page, "$90.00"), /\$99\.00/)).rejects.toThrow(/TWIN FAILED: .*element was missing/);
  });

  test("rejects: navigation / non-assertion error", async ({ page }) => {
    fast(page);
    await expect(
      expectCheckRejects(async () => {
        await page.goto("http://127.0.0.1:1/unreachable");
      }, /\$99\.00/)
    ).rejects.toThrow(/TWIN FAILED: .*not with an assertion error/);
  });

  test("rejects: action timeout", async ({ page }) => {
    fast(page);
    await page.setContent(totals("$99.00"));
    await expect(
      expectCheckRejects(() => page.getByRole("button", { name: "$99.00" }).click(), /\$99\.00/)
    ).rejects.toThrow(/TWIN FAILED: .*not with an assertion error/);
  });

  // --- received-value rule -------------------------------------------------

  test("rejects: wrong value only in the check's custom message", async ({ page }) => {
    await page.setContent(totals("$95.00"));
    const check = () => expect(page.getByText(/^Total\s*\$/), "the total must never show $99.00").toHaveText(/^Total\s*\$90\.00$/);
    await expect(expectCheckRejects(check, /\$99\.00/)).rejects.toThrow(/TWIN FAILED: the received value "Total\$95\.00" is not the wrong value/);
  });

  test("rejects: wrong value only in the check's expected value", async ({ page }) => {
    await page.setContent(totals("$95.00"));
    await expect(expectCheckRejects(() => expectOrderTotal(page, "$99.00"), /\$99\.00/)).rejects.toThrow(/TWIN FAILED: the received value "Total\$95\.00" is not the wrong value/);
  });

  test("rejects: assertion without a received value (expect.poll + toContain)", async ({ page }) => {
    await page.setContent(orders(8));
    const check = () => expect.poll(() => page.getByText(/^#\d+$/).allInnerTexts(), { message: "lists #9", timeout: 500 }).toContain("#9");
    await expect(expectCheckRejects(check, /#8/)).rejects.toThrow(/TWIN FAILED: the assertion did not report a received value/);
  });

  // --- journey 5 predicate (control order #8, target order #9) ---------------

  test("J5 rejects: empty received order list", async ({ page }) => {
    await page.setContent(orders());
    await expect(expectCheckRejects(() => expectOrderInHistory(page, J5.target), orderListDroppedTarget(J5))).rejects.toThrow(/TWIN FAILED/);
    expect(orderListDroppedTarget(J5)([])).toBe("the received order list is empty");
  });

  test("J5 rejects: received list without the control order", async ({ page }) => {
    await page.setContent(orders(7, 6));
    await expect(expectCheckRejects(() => expectOrderInHistory(page, J5.target), orderListDroppedTarget(J5))).rejects.toThrow(
      /TWIN FAILED: the received value \["#7","#6"\] is not the wrong value: the received order list does not contain the control order #8/
    );
  });

  test("J5 rejects: received list still contains the target order", async ({ page }) => {
    await page.setContent(orders(9, 8));
    // The real check passes on this page ...
    await expect(expectCheckRejects(() => expectOrderInHistory(page, J5.target), orderListDroppedTarget(J5))).rejects.toThrow(/TWIN FAILED: the check PASSED/);
    // ... and a check that fails for another reason is still not accepted.
    await expect(expectCheckRejects(() => expectOrderInHistory(page, 10), orderListDroppedTarget(J5))).rejects.toThrow(
      /TWIN FAILED: the received value \["#9","#8"\] is not the wrong value: the received order list still contains the target order #9/
    );
  });

  test("J5 accepts: received list has the control order and not the target", async ({ page }) => {
    await page.setContent(orders(8, 7));
    const { received, rejection } = await expectCheckRejects(() => expectOrderInHistory(page, J5.target), orderListDroppedTarget(J5));
    expect(received).toEqual(["#8", "#7"]);
    expect(rejection).toContain("toContainText");
  });
});
