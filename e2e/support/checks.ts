/**
 * One shared check per journey's key outcome. Normal tests call them expecting
 * success; twin tests call the SAME function after a fault was served and
 * expect it to reject naming the wrong value. Locators are user-visible text
 * and roles only.
 */
import { expect, type Page } from "@playwright/test";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Journey 1: the account page greets the new customer and shows their email. */
export async function expectSignedIn(page: Page, who: { firstName: string; email: string }) {
  await expect(page.getByText(/^Hello\b/).filter({ visible: true })).toHaveText(`Hello ${who.firstName}`);
  await expect(page.getByText(/^Signed in as:/).filter({ visible: true })).toHaveText(`Signed in as: ${who.email}`);
}

/** Journey 2: the cart page lists exactly one line for the product, qty 1, at the expected line total. */
export async function expectProductInCart(page: Page, item: { title: string; lineTotal: string }) {
  await expect(page.getByRole("heading", { name: "Cart", exact: true, level: 2 })).toBeVisible();
  const row = page.getByRole("row", { name: new RegExp(`^${escapeRe(item.title)}\\b`) });
  await expect(row).toHaveCount(1);
  await expect(row.getByRole("combobox")).toHaveValue("1");
  await expect(row.getByRole("cell").last()).toHaveText(item.lineTotal);
}

/** Journeys 3/4: the order summary's "Total" row shows exactly this amount. */
export async function expectOrderTotal(page: Page, total: string) {
  const totalRow = page.getByText(/^Total\s*\$[\d,]+\.\d\d$/).filter({ visible: true });
  await expect(totalRow).toHaveText(new RegExp(`^Total\\s*${escapeRe(total)}$`));
}

/** Journey 3: the confirmation page says the order was placed and shows its total. Returns the order number. */
export async function expectOrderConfirmed(page: Page, expected: { total: string }): Promise<number> {
  // exact: the whole element text must equal the sentence. A substring match
  // also hits Next's route announcer (role=alert), which copies the h1
  // ("Thank you!\nYour order was placed successfully.") after client navigation.
  await expect(page.getByText("Your order was placed successfully.", { exact: true })).toBeVisible();
  const numberText = page.getByText(/^Order number: \d+$/);
  await expect(numberText).toBeVisible();
  await expectOrderTotal(page, expected.total);
  return Number((await numberText.innerText()).replace(/\D/g, ""));
}

/**
 * Journey 5: the account's order history lists the given order number.
 * A web-first locator assertion (not expect.poll + toContain) so a failure
 * reports the received list of order numbers in matcherResult.actual.
 */
export async function expectOrderInHistory(page: Page, orderNumber: number) {
  await expect(page.getByRole("heading", { name: "Orders", exact: true, level: 1 })).toBeVisible();
  await expect(page.getByText(/^#\d+$/)).toContainText([new RegExp(`^#${orderNumber}$`)]);
}
