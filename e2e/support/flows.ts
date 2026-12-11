/** User-level steps shared by the journeys (not assertions of outcomes). */
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { COUNTRY, PRODUCT } from "./env";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function cartIdFrom(context: BrowserContext): Promise<string> {
  const c = (await context.cookies()).find((k) => k.name === "_medusa_cart_id");
  if (!c?.value) throw new Error("no cart cookie: the cart was not created");
  return c.value;
}

/** Search for the product, open it, add it to the cart. */
export async function findAndAddProduct(page: Page) {
  await page.goto(`/${COUNTRY}/search`);
  const box = page.getByRole("searchbox", { name: "Search products", exact: true });
  await box.fill(PRODUCT.searchTerm);
  await box.press("Enter");
  // Anchored, and no .first(): a second matching result is a strict-mode error, not a silent pick.
  const result = page.getByRole("link", { name: new RegExp(`^${escapeRe(PRODUCT.title)}\\b`) });
  await result.click();
  await expect(page.getByRole("heading", { name: PRODUCT.title, exact: true, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();
}

export async function openCart(page: Page) {
  await page.goto(`/${COUNTRY}/cart`);
  await expect(page.getByRole("heading", { name: "Summary", exact: true })).toBeVisible();
}

export async function applyPromoCode(page: Page, code: string) {
  // The toggle is a <button> nested in a <label>, so it has no usable role name.
  await page.getByText("Add Promotion Code(s)", { exact: true }).click();
  await page.locator("form", { has: page.getByRole("button", { name: "Apply", exact: true }) }).getByRole("textbox").fill(code);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText(code, { exact: true })).toBeVisible();
}

export type Shopper = { firstName: string; lastName: string; email: string };

/** From the cart: address -> free delivery -> manual payment -> place order. */
export async function checkoutWithManualPayment(page: Page, shopper: Shopper) {
  await page.getByRole("link", { name: "Go to checkout", exact: true }).click();
  const addressHeading = page.getByRole("heading", { name: "Shipping Address", exact: true, level: 2 });
  await expect(addressHeading).toBeVisible();
  // Delivery and payment have their own "Edit" buttons, so scope to the
  // address step's header row (the heading's next sibling) instead of .first().
  const editAddress = addressHeading.locator("xpath=following-sibling::*").getByRole("button", { name: "Edit", exact: true });
  if (!(await field(page, "First name").isVisible())) await editAddress.click();
  await field(page, "First name").fill(shopper.firstName);
  await field(page, "Last name").fill(shopper.lastName);
  await field(page, "Address").first().fill("1 Demo Street");
  await field(page, "Postal code").fill("78701");
  await field(page, "City").fill("Austin");
  await field(page, "State / Province").fill("TX");
  const email = field(page, "Email");
  if (await email.isEditable()) await email.fill(shopper.email);
  await page.getByRole("button", { name: "Continue to delivery", exact: true }).click();

  await page.getByRole("radio", { name: /^Free Shipping\b/ }).click();
  await page.getByRole("button", { name: "Continue to payment", exact: true }).click();

  await page.getByRole("radio", { name: /^Manual Payment\b/ }).click();
  await page.getByRole("button", { name: "Continue to review", exact: true }).click();

  await page.getByRole("button", { name: "Place order", exact: true }).click();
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
