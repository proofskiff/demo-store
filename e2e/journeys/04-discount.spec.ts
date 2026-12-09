import { test, expect } from "../support/fixtures";
import { PRODUCT, PROMO } from "../support/env";
import { expectOrderTotal } from "../support/checks";
import { applyPromoCode, cartIdFrom, findAndAddProduct, openCart } from "../support/flows";
import { deleteFault, expectFaultServed, registerFault, type FaultSpec } from "../support/faults";
import { expectCheckRejects, recordTwinProof } from "../support/twin";

test.describe("Journey 4: discount code SAVE10", () => {
  test("SAVE10 takes $10 off the $100.00 product: total shows $90.00", async ({ page }, testInfo) => {
    await findAndAddProduct(page);
    await openCart(page);
    await expectOrderTotal(page, PRODUCT.price);
    await applyPromoCode(page, PROMO.code);
    await expectOrderTotal(page, PROMO.discountedTotal);
    await page.screenshot({ path: testInfo.outputPath("final-state.png"), fullPage: true });
  });

  test("twin: a served wrong total ($99.00) makes expectOrderTotal reject", async ({ page, context }, testInfo) => {
    await findAndAddProduct(page);
    const fault: FaultSpec = { cartId: await cartIdFrom(context), path: "cart.total", value: 99, note: "J4 twin" };
    const id = await registerFault(fault);
    try {
      await openCart(page);
      await applyPromoCode(page, PROMO.code);
      // The discount line proves the promo was applied; only the total was altered.
      await expect(page.getByText("Discount", { exact: true })).toBeVisible();
      const served = await expectFaultServed(id);
      const { received, rejection } = await expectCheckRejects(() => expectOrderTotal(page, PROMO.discountedTotal), /^Total\s*\$99\.00$/);
      await recordTwinProof(testInfo, { journey: "04-discount", check: "expectOrderTotal(page, '$90.00')", fault, served, received, rejection });
    } finally {
      await deleteFault(id);
    }
  });
});
