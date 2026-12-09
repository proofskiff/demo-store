import { test, expect } from "../support/fixtures";
import { PRODUCT } from "../support/env";
import { expectProductInCart } from "../support/checks";
import { cartIdFrom, findAndAddProduct, openCart } from "../support/flows";
import { deleteFault, expectFaultServed, registerFault, servedReport, type FaultSpec } from "../support/faults";
import { expectCheckRejects, recordTwinProof } from "../support/twin";

test.describe("Journey 2: find the product and add it to the cart", () => {
  test("search finds the notebook; adding it puts one $100.00 line in the cart", async ({ page }, testInfo) => {
    await findAndAddProduct(page);
    await openCart(page);
    await expectProductInCart(page, { title: PRODUCT.title, lineTotal: PRODUCT.price });
    await page.screenshot({ path: testInfo.outputPath("final-state.png"), fullPage: true });
  });

  test("twin: a served wrong line total ($99.00) makes expectProductInCart reject", async ({ page, context }, testInfo) => {
    await findAndAddProduct(page);
    const fault: FaultSpec = { cartId: await cartIdFrom(context), path: "cart.items.0.total", value: 99, note: "J2 twin" };
    const id = await registerFault(fault);
    try {
      // Changing the quantity is a normal cart mutation; it revalidates the
      // storefront's cached cart, so the next render fetches through the proxy.
      await openCart(page);
      const qty = page.getByRole("row", { name: new RegExp(PRODUCT.title) }).getByRole("combobox");
      await qty.selectOption("2");
      await expect.poll(async () => (await servedReport(id)).servedCount, { message: "fault served after qty change" }).toBeGreaterThan(0);
      await qty.selectOption("1");
      await expect.poll(async () => (await servedReport(id)).servedCount, { message: "fault served after qty reset" }).toBeGreaterThan(1);
      // Re-render the page from the (now altered) cart response so the check
      // never races a stale, pre-fault render.
      await page.reload();
      const rejection = await expectCheckRejects(
        () => expectProductInCart(page, { title: PRODUCT.title, lineTotal: PRODUCT.price }),
        /\$99\.00/
      );
      const served = await expectFaultServed(id);
      await recordTwinProof(testInfo, { journey: "02-find-and-add", check: "expectProductInCart(page, { title, lineTotal: '$100.00' })", fault, served, rejection });
    } finally {
      await deleteFault(id);
    }
  });
});
