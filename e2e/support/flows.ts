/** User-level steps shared by the journeys (not assertions of outcomes). */
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { COUNTRY, PRODUCT } from "./env";

export async function cartIdFrom(context: BrowserContext): Promise<string> {
  const c = (await context.cookies()).find((k) => k.name === "_medusa_cart_id");
  if (!c?.value) throw new Error("no cart cookie: the cart was not created");
  return c.value;
}

/** Search for the product, open it, add it to the cart. */
export async function findAndAddProduct(page: Page) {
  await page.goto(`/${COUNTRY}/search`);
  const box = page.getByRole("searchbox", { name: "Search products" });
  await box.fill(PRODUCT.searchTerm);
  await box.press("Enter");
  const result = page.getByRole("link", { name: new RegExp(PRODUCT.title) }).first();
  await result.click();
  await expect(page.getByRole("heading", { name: PRODUCT.title, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("button", { name: "Cart (1)" })).toBeVisible();
}

export async function openCart(page: Page) {
  await page.goto(`/${COUNTRY}/cart`);
  await expect(page.getByRole("heading", { name: "Summary" })).toBeVisible();
}

export async function applyPromoCode(page: Page, code: string) {
  // The toggle is a <button> nested in a <label>, so it has no usable role name.
  await page.getByText("Add Promotion Code(s)", { exact: true }).click();
  await page.locator("form", { has: page.getByRole("button", { name: "Apply" }) }).getByRole("textbox").fill(code);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText(code, { exact: true })).toBeVisible();
}

export type Shopper = { firstName: string; lastName: string; email: string };

/** From the cart: address -> free delivery -> manual payment -> place order. */
export async function checkoutWithManualPayment(page: Page, shopper: Shopper) {
  await page.getByRole("link", { name: "Go to checkout" }).click();
  await expect(page.getByRole("heading", { name: "Shipping Address" })).toBeVisible();
  const editAddress = page.getByRole("button", { name: "Edit" }).first();
  if (!(await field(page, "First name").isVisible())) await editAddress.click();
  await field(page, "First name").fill(shopper.firstName);
  await field(page, "Last name").fill(shopper.lastName);
  await field(page, "Address").first().fill("1 Demo Street");
  await field(page, "Postal code").fill("78701");
  await field(page, "City").fill("Austin");
  await field(page, "State / Province").fill("TX");
  const email = field(page, "Email");
  if (await email.isEditable()) await email.fill(shopper.email);
  await page.getByRole("button", { name: "Continue to delivery" }).click();

  await page.getByRole("radio", { name: /Free Shipping/ }).click();
  await page.getByRole("button", { name: "Continue to payment" }).click();

  await page.getByRole("radio", { name: /Manual Payment/ }).click();
  await page.getByRole("button", { name: "Continue to review" }).click();

  await page.getByRole("button", { name: "Place order" }).click();
  await page.waitForURL(/\/order\/[^/]+\/confirmed/, { timeout: 30_000 });
}

/**
 * The storefront's <label htmlFor={name}> is not associated with its input
 * (the input has no id), so getByLabel() cannot work. Locate the input that
 * sits next to the visible label text instead.
 */
export function field(page: Page, label: string) {
  const re = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\*?$`);
  return page.locator("label", { hasText: re }).locator("xpath=preceding-sibling::input").first();
}
