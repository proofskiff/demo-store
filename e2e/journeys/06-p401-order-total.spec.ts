import { customerTest as test, expect } from "../support/fixtures";
import { PRODUCT } from "../support/env";
import { expectOrderConfirmed } from "../support/checks";
import { checkoutWithManualPayment, findAndAddProduct, openCart } from "../support/flows";

test.describe("P401: order total", () => {
  // P401 repeat-check commit
  test("order confirmation total is $100.00", async ({ page, customer }) => {
    await findAndAddProduct(page);
    await openCart(page);
    await checkoutWithManualPayment(page, customer);
    const orderNumber = await expectOrderConfirmed(page, { total: PRODUCT.price });
    expect(orderNumber).toBeGreaterThan(0);
  });
});
// P401 repeat: comment-only change to produce a new head SHA
