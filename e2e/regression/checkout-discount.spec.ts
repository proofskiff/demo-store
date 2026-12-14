/**
 * Regression check (synthetic data only): the discounted total at checkout, before the order is placed.
 * A guest adds the $100.00 notebook, applies SAVE10 in the cart, then walks the checkout to the review step and
 * checks the order total reads $90.00 while the "Place order" button is still there and not clicked.
 * The approved case IDs it proves come from the plan (PS_CASES_CHECKOUT_DISCOUNT, comma-separated); each is a ps-case
 * annotation so make_seal.py records one outcome per case. Screenshots go to $PS_OUT. No order is placed.
 */
import path from "node:path";
import fs from "node:fs";
import { test, expect } from "@playwright/test";
import { PRODUCT, PROMO } from "../support/env";
import { expectOrderTotal } from "../support/checks";
import { applyPromoCode, field, findAndAddProduct, openCart } from "../support/flows";

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.resolve(ROOT, process.env.PS_OUT || "test-results/regression");
fs.mkdirSync(OUT, { recursive: true });

test("regression: SAVE10 total of $90.00 shows at checkout review, before Place order", async ({ page }) => {
  for (const id of (process.env.PS_CASES_CHECKOUT_DISCOUNT || "").split(",").map((x) => x.trim()).filter(Boolean))
    test.info().annotations.push({ type: "ps-case", description: id });
  test.setTimeout(150_000);
  page.setDefaultTimeout(20_000);
  await findAndAddProduct(page);
  await openCart(page);
  await expectOrderTotal(page, PRODUCT.price);
  await applyPromoCode(page, PROMO.code);
  await expectOrderTotal(page, PROMO.discountedTotal);
  await page.screenshot({ path: path.join(OUT, "r1-cart-save10.png"), fullPage: true });

  await page.getByRole("link", { name: "Go to checkout", exact: true }).click();
  const addressHeading = page.getByRole("heading", { name: "Shipping Address", exact: true, level: 2 });
  await expect(addressHeading).toBeVisible();
  const editAddress = addressHeading.locator("xpath=following-sibling::*").getByRole("button", { name: "Edit", exact: true });
  if (!(await field(page, "First name").isVisible())) await editAddress.click();
  await field(page, "First name").fill("Regression");
  await field(page, "Last name").fill("Guest");
  await field(page, "Address").first().fill("1 Demo Street");
  await field(page, "Postal code").fill("78701");
  await field(page, "City").fill("Austin");
  await field(page, "State / Province").fill("TX");
  const email = field(page, "Email");
  if (await email.isEditable()) await email.fill(`regression-${Date.now()}@example.test`);
  await page.getByRole("button", { name: "Continue to delivery", exact: true }).click();
  await page.getByRole("radio", { name: /^Free Shipping\b/ }).click();
  await page.getByRole("button", { name: "Continue to payment", exact: true }).click();
  await page.getByRole("radio", { name: /^Manual Payment\b/ }).click();
  await page.getByRole("button", { name: "Continue to review", exact: true }).click();

  const place = page.getByRole("button", { name: "Place order", exact: true });
  await expect(place).toBeVisible();
  await expect(place).toBeEnabled();
  await expectOrderTotal(page, PROMO.discountedTotal);
  await expect(page.getByText(PROMO.code, { exact: true }).first()).toBeVisible();
  expect(page.url()).toMatch(/\/checkout/);
  await page.screenshot({ path: path.join(OUT, "r2-checkout-review-before-place-order.png"), fullPage: true });
});
