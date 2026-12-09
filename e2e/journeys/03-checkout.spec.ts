import { customerTest as test, expect } from "../support/fixtures";
import { PRODUCT } from "../support/env";
import { expectOrderConfirmed } from "../support/checks";
import { checkoutWithManualPayment, findAndAddProduct, openCart } from "../support/flows";
import { deleteFault, expectFaultServed, registerFault, type FaultSpec } from "../support/faults";
import { expectCheckRejects, recordTwinProof } from "../support/twin";

test.describe("Journey 3: checkout with the manual test payment", () => {
  test("a signed-in customer checks out and sees the order confirmation for $100.00", async ({ page, customer }, testInfo) => {
    await findAndAddProduct(page);
    await openCart(page);
    await checkoutWithManualPayment(page, customer);
    const orderNumber = await expectOrderConfirmed(page, { total: PRODUCT.price });
    expect(orderNumber).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath("final-state.png"), fullPage: true });
  });

  test("twin: a served wrong order total ($99.00) makes expectOrderConfirmed reject", async ({ page, customer }, testInfo) => {
    await findAndAddProduct(page);
    await openCart(page);
    // Scoped to this worker's own customer; only the order-detail GET is altered.
    const fault: FaultSpec = { customerId: customer.id, path: "order.total", value: 99, method: "GET", urlIncludes: "/store/orders/", note: "J3 twin" };
    const id = await registerFault(fault);
    try {
      await checkoutWithManualPayment(page, customer);
      const { received, rejection } = await expectCheckRejects(() => expectOrderConfirmed(page, { total: PRODUCT.price }), /^Total\s*\$99\.00$/);
      const served = await expectFaultServed(id);
      await recordTwinProof(testInfo, { journey: "03-checkout", check: "expectOrderConfirmed(page, { total: '$100.00' })", fault, served, received, rejection });
    } finally {
      await deleteFault(id);
    }
  });
});
