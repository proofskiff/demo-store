import { customerTest as test } from "../support/fixtures";
import { COUNTRY, PRODUCT } from "../support/env";
import { expectOrderConfirmed, expectOrderInHistory } from "../support/checks";
import { checkoutWithManualPayment, findAndAddProduct, openCart } from "../support/flows";
import { deleteFault, expectFaultServed, registerFault, type FaultSpec } from "../support/faults";
import { expectCheckRejects, recordTwinProof } from "../support/twin";
import { orderListDroppedTarget } from "../support/received";
import type { Page } from "@playwright/test";
import type { SeededCustomer } from "../support/fixtures";

async function placeOrder(page: Page, customer: SeededCustomer) {
  await findAndAddProduct(page);
  await openCart(page);
  await checkoutWithManualPayment(page, customer);
  return expectOrderConfirmed(page, { total: PRODUCT.price });
}

test.describe("Journey 5: order history shows the placed order", () => {
  test("the order just placed appears in Account > Orders", async ({ page, customer }, testInfo) => {
    const orderNumber = await placeOrder(page, customer);
    await page.goto(`/${COUNTRY}/account/orders`);
    await expectOrderInHistory(page, orderNumber);
    await page.screenshot({ path: testInfo.outputPath("final-state.png"), fullPage: true });
  });

  test("twin: an order list that drops the new order (control order still listed) makes expectOrderInHistory reject", async ({ page, customer }, testInfo) => {
    // Control order first, then the target: newest first, so both are on the
    // first page and the control sits right below the target.
    const controlOrder = await placeOrder(page, customer);
    const orderNumber = await placeOrder(page, customer);
    const fault: FaultSpec = { customerId: customer.id, path: "orders", removeWhere: { display_id: orderNumber }, method: "GET", urlIncludes: "/store/orders", note: "J5 twin" };
    const id = await registerFault(fault);
    try {
      await page.goto(`/${COUNTRY}/account/orders`);
      const { received, rejection } = await expectCheckRejects(
        () => expectOrderInHistory(page, orderNumber),
        orderListDroppedTarget({ control: controlOrder, target: orderNumber })
      );
      const served = await expectFaultServed(id);
      await recordTwinProof(testInfo, {
        journey: "05-order-history",
        check: `expectOrderInHistory(page, ${orderNumber})`,
        controlOrder: `#${controlOrder}`,
        targetOrder: `#${orderNumber}`,
        fault,
        served,
        received,
        rejection,
      });
    } finally {
      await deleteFault(id);
    }
  });
});
