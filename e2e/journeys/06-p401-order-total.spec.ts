import { customerTest as test, expect } from "../support/fixtures";
import { PRODUCT } from "../support/env";
import { expectOrderConfirmed } from "../support/checks";
import { checkoutWithManualPayment, findAndAddProduct, openCart } from "../support/flows";
import { deleteFault, registerFault, type FaultSpec } from "../support/faults";

test.describe("P401: order total", () => {
  test("order confirmation total is $100.00", async ({ page, customer }) => {
    await findAndAddProduct(page);
    await openCart(page);
    const fault: FaultSpec = { customerId: customer.id, path: "order.total", value: 99, method: "GET", urlIncludes: "/store/orders/", note: "P401 red" };
    const id = await registerFault(fault);
    try {
      await checkoutWithManualPayment(page, customer);
      const orderNumber = await expectOrderConfirmed(page, { total: PRODUCT.price });
      expect(orderNumber).toBeGreaterThan(0);
    } finally {
      await deleteFault(id);
    }
  });
});
