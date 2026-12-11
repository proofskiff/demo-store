/**
 * Guide 212, scenario 3 (synthetic data): sales tax is recalculated after the shipping address changes.
 *
 * One $80.00 item, the seeded $10.00 coupon (SAVE10), $0.00 shipping. Test tax regions (created here
 * through the Admin API, removed afterwards): address A = Texas at 5%, address B = California at 8%.
 * The shopper enters A, sees $3.50 tax / $73.50, changes the address to B in the same checkout,
 * places the order, then reopens it by ID. The saved tax must equal the independently
 * recalculated amount ((80.00 - 10.00) x 8% = $5.60) and the total $75.60.
 *
 * TAX_MUTATION=stale-tax registers a fault on the demo fault proxy so the reopened order
 * still reports address A's $3.50 tax / $73.50 total. The test must then fail.
 */
import fs from "node:fs";
import path from "node:path";
import { customerTest as test, expect } from "../support/fixtures";
import { applyPromoCode, field } from "../support/flows";
import { registerFault, deleteFault, expectFaultServed } from "../support/faults";
import { COUNTRY, ROOT } from "../support/env";
import type { Page } from "@playwright/test";

const API = process.env.MEDUSA_BACKEND_URL || "http://127.0.0.1:9000";
const PROXY = process.env.FAULT_PROXY_URL || "http://127.0.0.1:9100"; // reads through the proxy, like the storefront
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@proofskiff.test";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "demo-admin-password";
const OUT = path.resolve(ROOT, process.env.TAX_OUT || "test-results/tax");
const MUTATION = process.env.TAX_MUTATION || "";
const HANDLE = "tax-fixture-mug";
const PRICE = 80, COUPON = 10;
const A = { province: "TX", ratePct: 5 }, B = { province: "CA", ratePct: 8 };
const money = (n: number) => "$" + n.toFixed(2);
const cents = (n: number) => Math.round(n * 100) / 100;

async function api(base: string, method: string, p: string, body?: unknown, token?: string) {
  const res = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

const created: string[] = [];
let token = "";

test.beforeAll(async () => {
  token = (await api(API, "POST", "/auth/user/emailpass", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).token;
  const a = (m: string, p: string, b?: unknown) => api(API, m, p, b, token);
  // Test tax setup: US country region + two province regions with their own default rate.
  const existing = (await a("GET", "/admin/tax-regions?country_code=us&fields=id,province_code")).tax_regions;
  if (existing.length) throw new Error("a US tax region already exists; this test expects to own the tax setup");
  const us = (await a("POST", "/admin/tax-regions", { country_code: "us", provider_id: "tp_system" })).tax_region;
  created.push(us.id);
  for (const r of [A, B]) {
    const reg = (await a("POST", "/admin/tax-regions", { country_code: "us", province_code: r.province.toLowerCase(), parent_id: us.id, default_tax_rate: { rate: r.ratePct, code: `TEST-${r.province}`, name: `Test tax ${r.province} ${r.ratePct}%` } })).tax_region;
    created.push(reg.id);
  }
  // $80.00 product (setup data).
  const have = (await a("GET", `/admin/products?handle=${HANDLE}&fields=id`)).products;
  if (!have.length) {
    const store = (await a("GET", "/admin/stores?fields=default_sales_channel_id")).stores[0];
    const profile = (await a("GET", "/admin/shipping-profiles")).shipping_profiles.find((p: any) => p.type === "default");
    await a("POST", "/admin/products", {
      title: "Tax Fixture Mug", handle: HANDLE, status: "published", shipping_profile_id: profile.id,
      sales_channels: [{ id: store.default_sales_channel_id }], options: [{ title: "Edition", values: ["Standard"] }],
      variants: [{ title: "Standard", sku: "PS-TAX-MUG", manage_inventory: false, options: { Edition: "Standard" }, prices: [{ currency_code: "usd", amount: PRICE }] }],
    });
  }
});

test.afterAll(async () => {
  for (const id of [...created].reverse()) await api(API, "DELETE", `/admin/tax-regions/${id}`, undefined, token).catch(() => {});
});

async function row(page: Page, label: string) {
  const el = page.locator("span", { hasText: new RegExp(`^${label}$`) }).filter({ visible: true }).first().locator("xpath=following-sibling::span[1]");
  return (await el.innerText()).replace(/\s+/g, "");
}
async function setProvince(page: Page, province: string) {
  await field(page, "State / Province").fill(province);
  await page.getByRole("button", { name: "Continue to delivery", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Delivery", exact: true, level: 2 })).toBeVisible();
}

test("tax is recalculated after the shipping address changes (guide 212, scenario 3)", async ({ page, browser, customer }, testInfo) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT, { recursive: true });
  const shot = (n: string, p: Page = page) => p.screenshot({ path: path.join(OUT, n), fullPage: true });
  const rec: Record<string, unknown> = { mutation: MUTATION || "none" };
  const taxA = cents(((PRICE - COUPON) * A.ratePct) / 100), totalA = cents(PRICE - COUPON + taxA);
  const taxB = cents(((PRICE - COUPON) * B.ratePct) / 100), totalB = cents(PRICE - COUPON + taxB);
  rec.expected = { addressA: { tax: taxA, total: totalA }, addressB: { tax: taxB, total: totalB } };

  // Cart: one $80 item + coupon.
  await page.goto(`/${COUNTRY}/products/${HANDLE}`);
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();
  await page.goto(`/${COUNTRY}/cart`);
  await applyPromoCode(page, "SAVE10");
  await expect(page.getByTestId("cart-discount")).toHaveAttribute("data-value", String(COUPON));

  // Address A.
  await page.getByRole("link", { name: "Go to checkout", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Shipping Address", exact: true, level: 2 })).toBeVisible();
  await field(page, "First name").fill(customer.firstName);
  await field(page, "Last name").fill(customer.lastName);
  await field(page, "Address").first().fill("1 Demo Street");
  await field(page, "Postal code").fill("78701");
  await field(page, "City").fill("Austin");
  const email = field(page, "Email");
  if (await email.isEditable()) await email.fill(customer.email);
  await setProvince(page, A.province);
  await expect(page.getByTestId("cart-taxes")).toHaveAttribute("data-value", String(taxA));
  expect(await row(page, "Taxes")).toBe(money(taxA));
  expect(await row(page, "Total")).toBe(money(totalA));
  await shot("01-address-A-checkout.png");
  rec.address_A_seen = { tax: await row(page, "Taxes"), total: await row(page, "Total") };

  // Change to address B in the same checkout.
  await page.getByTestId("edit-address-button").click();
  await field(page, "City").fill("Los Angeles");
  await field(page, "Postal code").fill("90001");
  await setProvince(page, B.province);
  await expect(page.getByTestId("cart-taxes")).toHaveAttribute("data-value", String(taxB));
  expect(await row(page, "Taxes")).toBe(money(taxB));
  expect(await row(page, "Total")).toBe(money(totalB));
  await shot("02-address-B-checkout.png");
  rec.address_B_seen = { tax: await row(page, "Taxes"), total: await row(page, "Total") };

  // Complete the order.
  await page.getByRole("radio", { name: /^Free Shipping\b/ }).click();
  await page.getByRole("button", { name: "Continue to payment", exact: true }).click();
  await page.getByRole("radio", { name: /^Manual Payment\b/ }).click();
  await page.getByRole("button", { name: "Continue to review", exact: true }).click();
  await page.getByRole("button", { name: "Place order", exact: true }).click();
  await page.waitForURL(/\/order\/[^/]+\/confirmed/, { timeout: 30_000 });
  const orderId = page.url().match(/\/order\/([^/]+)\/confirmed/)![1];
  rec.order_id = orderId;
  await expect(page.getByText("Your order was placed successfully.", { exact: true })).toBeVisible();
  await shot("03-order-confirmed.png");

  // Stale-tax fixture: the reopened order keeps address A's tax.
  let faultIds: string[] = [];
  if (MUTATION === "stale-tax") {
    faultIds = [
      await registerFault({ orderId, path: "order.tax_total", value: taxA, note: "reopened order keeps address A tax" }),
      await registerFault({ orderId, path: "order.total", value: totalA, note: "reopened order keeps address A total" }),
    ];
  }
  try {
    // Reopen by ID: fresh browser context, signed in as the same shopper, order page by URL.
    const ctx = await browser.newContext({ storageState: testInfo.project.use.storageState as any, viewport: { width: 1280, height: 900 } });
    const re = await ctx.newPage();
    await re.goto(`/${COUNTRY}/order/${orderId}/confirmed`);
    await expect(re.getByText("Your order was placed successfully.", { exact: true })).toBeVisible();
    const shownTax = await row(re, "Taxes"), shownTotal = await row(re, "Total");
    await shot("04-order-reopened.png", re);
    await ctx.close();

    // Saved record read through the same API path the storefront uses.
    const saved = (await api(PROXY, "GET", `/admin/orders/${orderId}?fields=id,tax_total,total,discount_total,discount_subtotal,subtotal,shipping_address.province,shipping_address.city`, undefined, token)).order;
    rec.reopened = { page_tax: shownTax, page_total: shownTotal, saved_tax: saved.tax_total, saved_total: saved.total, saved_discount: saved.discount_subtotal, saved_discount_total_incl_tax: saved.discount_total, saved_province: saved.shipping_address.province, saved_city: saved.shipping_address.city };
    fs.writeFileSync(path.join(OUT, "result.json"), JSON.stringify(rec, null, 2));

    expect(saved.shipping_address.province.toUpperCase(), "saved address is B").toBe(B.province);
    expect(saved.discount_subtotal, "saved discount (before tax)").toBe(COUPON);
    expect(saved.tax_total, "saved tax equals the recalculated amount for address B").toBe(taxB);
    expect(saved.tax_total, "saved tax is not address A's").not.toBe(taxA);
    expect(saved.total, "saved total").toBe(totalB);
    expect(shownTax, "reopened page tax").toBe(money(taxB));
    expect(shownTotal, "reopened page total").toBe(money(totalB));
  } finally {
    if (faultIds.length) { rec.fault_served = (await expectFaultServed(faultIds[0])).servedCount; for (const f of faultIds) await deleteFault(f); fs.writeFileSync(path.join(OUT, "result.json"), JSON.stringify(rec, null, 2)); }
  }
});
