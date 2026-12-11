/**
 * Admin portal flow (synthetic data only): sign in, find a recent order, edit its
 * quantity, adjust stock for that SKU, verify both, sign out, check the redirect.
 *
 * Writes one full-page 1440 px screenshot per step plus results.json to
 * $ADMIN_FLOW_OUT (default test-results/admin-flow). Each step records its
 * assertions; a failing step is recorded as "fail" and the test then stops.
 */
import fs from "node:fs";
import path from "node:path";
import { customerTest as test, expect } from "../support/fixtures";
import { expectOrderConfirmed } from "../support/checks";
import { checkoutWithManualPayment, findAndAddProduct, openCart } from "../support/flows";
import { PRODUCT, ROOT } from "../support/env";
import type { Page } from "@playwright/test";

const ADMIN = process.env.MEDUSA_ADMIN_URL || "http://localhost:9000";
const API = process.env.MEDUSA_BACKEND_URL || "http://127.0.0.1:9000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@proofskiff.test";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "demo-admin-password";
const OUT = path.resolve(ROOT, process.env.ADMIN_FLOW_OUT || "test-results/admin-flow");
const SKU = "PS-NOTEBOOK-STD";
const START_STOCK = 50;
const NEW_STOCK = 45; // the adjustment this flow makes: 50 -> 45
const NEW_QTY = 2;
const inStockHeader = new RegExp("In stock" + String.fromCharCode(92) + "s*" + NEW_STOCK + " across 1 locations");

type Rec = { step: number; name: string; status: "pass" | "fail"; screenshot: string; assertions: string[]; error?: string; ms: number };

async function adminApi(method: string, p: string, body?: unknown, token?: string) {
  const res = await fetch(API + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : {} };
}
const adminToken = async () => (await adminApi("POST", "/auth/user/emailpass", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).json.token as string;

/** Test-data setup via the documented Admin API: the seeded notebook does not track stock, so give it a stocked inventory item. */
async function ensureStocked(): Promise<string> {
  const t = await adminToken();
  const { json: prod } = await adminApi("GET", "/admin/products?handle=proofskiff-field-notebook&fields=id,*variants", undefined, t);
  const pid = prod.products[0].id, vid = prod.products[0].variants[0].id;
  let { json: inv } = await adminApi("GET", `/admin/inventory-items?sku=${SKU}&fields=id,*location_levels`, undefined, t);
  let item = inv.inventory_items[0];
  if (!item) {
    const { json: locs } = await adminApi("GET", "/admin/stock-locations?name=US Warehouse (ProofSkiff demo)", undefined, t);
    item = (await adminApi("POST", "/admin/inventory-items", { sku: SKU, title: PRODUCT.title ?? "ProofSkiff Field Notebook" }, t)).json.inventory_item;
    await adminApi("POST", `/admin/inventory-items/${item.id}/location-levels`, { location_id: locs.stock_locations[0].id, stocked_quantity: START_STOCK }, t);
    await adminApi("POST", `/admin/products/${pid}/variants/${vid}`, { manage_inventory: true }, t);
    await adminApi("POST", `/admin/products/${pid}/variants/${vid}/inventory-items`, { inventory_item_id: item.id, required_quantity: 1 }, t);
  }
  // Always start the flow from the same stock level so reruns are comparable.
  const lvl = (await adminApi("GET", `/admin/inventory-items/${item.id}?fields=id,*location_levels`, undefined, t)).json.inventory_item.location_levels[0];
  await adminApi("POST", `/admin/inventory-items/${item.id}/location-levels/${lvl.location_id}`, { stocked_quantity: START_STOCK }, t);
  return item.id as string;
}
async function stockOf(itemId: string) {
  const t = await adminToken();
  const { json } = await adminApi("GET", `/admin/inventory-items/${itemId}?fields=id,*location_levels`, undefined, t);
  const l = json.inventory_item.location_levels[0];
  return { stocked: l.stocked_quantity as number, reserved: l.reserved_quantity as number };
}

test("admin portal: edit an order, adjust its SKU's stock, verify, sign out", async ({ page, browser, customer }) => {
  test.setTimeout(240_000);
  fs.mkdirSync(OUT, { recursive: true });
  const itemId = await ensureStocked();
  const before = await stockOf(itemId);

  // Setup (not a flow step): a synthetic shopper places an order through the storefront.
  await findAndAddProduct(page);
  await openCart(page);
  await checkoutWithManualPayment(page, customer);
  const orderNumber = await expectOrderConfirmed(page, { total: PRODUCT.price });

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1300 } });
  const admin = await ctx.newPage();
  admin.setDefaultTimeout(15_000);
  const records: Rec[] = [];
  const notes: Record<string, unknown> = { order_number: orderNumber, stock_before_flow: before };

  async function step(n: number, name: string, assertions: string[], file: string, fn: (p: Page) => Promise<void>) {
    const t0 = Date.now();
    const rec: Rec = { step: n, name, status: "pass", screenshot: file, assertions, ms: 0 };
    try { await fn(admin); }
    catch (e) { rec.status = "fail"; rec.error = String((e as Error).message).replace(/\x1b\[[0-9;]*m/g, "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3).join(" | ").slice(0, 400); }
    await admin.screenshot({ path: path.join(OUT, file), fullPage: true });
    rec.ms = Date.now() - t0;
    records.push(rec);
    fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ generated_at: new Date().toISOString(), viewport: "1440x1300 viewport, full-page capture", data: "synthetic", notes, steps: records, passed: records.filter((r) => r.status === "pass").length, failed: records.filter((r) => r.status === "fail").length }, null, 2));
    if (rec.status === "fail") throw new Error(`step ${n} "${name}" failed: ${rec.error}`);
  }

  const orderRow = () => admin.locator("table tbody tr").filter({ hasText: new RegExp(`#${orderNumber}(?!\\d)`) }).first();

  await step(1, "Sign in to the admin portal", ["URL leaves /login", "sidebar link 'Orders' is visible", "signed-in email shown in the account menu"], "01-signed-in.png", async (p) => {
    await p.goto(`${ADMIN}/app/login`, { waitUntil: "networkidle" });
    // The admin app can hydrate after the first fill on a cold CI runner and reset the form; retry until the values stick.
    await expect(async () => {
      await p.locator("input[name=email]").fill(ADMIN_EMAIL);
      await p.locator("input[name=password]").fill(ADMIN_PASSWORD);
      await expect(p.locator("input[name=email]")).toHaveValue(ADMIN_EMAIL);
      await expect(p.locator("input[name=password]")).toHaveValue(ADMIN_PASSWORD);
    }).toPass({ timeout: 20_000 });
    await p.getByRole("button", { name: /Continue/ }).click();
    await expect(p).not.toHaveURL(/login/);
    await expect(p.getByRole("link", { name: "Orders" }).first()).toBeVisible();
    await expect(p.getByRole("button", { name: new RegExp(ADMIN_EMAIL) })).toBeVisible();
  });

  await step(2, "Find the recent order", [`order list has a row #${orderNumber}`, "row shows Not fulfilled and $ 100.00 USD", `detail page heading is #${orderNumber} with 1x ${SKU}`], "02-order-found.png", async (p) => {
    await p.goto(`${ADMIN}/app/orders`);
    await expect(orderRow()).toBeVisible();
    await expect(orderRow()).toContainText("Not fulfilled");
    await expect(orderRow()).toContainText("$ 100.00 USD");
    await orderRow().click();
    await expect(p.locator("main").getByText(`#${orderNumber}`, { exact: true }).first()).toBeVisible();
    await expect(p.locator("main")).toContainText(SKU);
    await expect(p.locator("main")).toContainText("1x");
  });

  await step(3, `Edit the order: quantity 1 -> ${NEW_QTY}`, ["Edit Order panel shows New total $ 200.00 USD", "after confirming, header shows no pending edit request", `order summary shows ${NEW_QTY}x and Order Total $200.00`], "03-order-edited.png", async (p) => {
    await p.getByRole("heading", { name: "Summary" }).locator("xpath=ancestor::div[1]").getByRole("button").last().click();
    await p.getByRole("menuitem", { name: "Edit order" }).click();
    const dlg = p.locator("[role=dialog]").last();
    const q = dlg.locator("input[type=number]");
    await q.fill(String(NEW_QTY));
    await q.press("Tab");
    await expect(dlg).toContainText("$ 200.00 USD");
    await dlg.locator("input[name=send_notification]").uncheck();
    await dlg.getByRole("button", { name: "Confirm Edit" }).click();
    await p.getByRole("alertdialog").getByRole("button", { name: "Continue" }).click();
    // A price increase leaves the edit "requested" until the customer pays; the admin force-confirms it.
    await p.getByRole("button", { name: "Force confirm" }).click();
    await p.getByRole("alertdialog").getByRole("button", { name: /Continue|Confirm/ }).click({ timeout: 3000 }).catch(() => {}); // some versions confirm at once
    await expect(p.getByText("Order edit requested")).toHaveCount(0);
    await expect(p.locator("main")).toContainText(`${NEW_QTY}x`);
    await expect(p.locator("main")).toContainText("$200.00");
  });

  await step(4, `Adjust inventory for ${SKU}: in stock ${START_STOCK} -> ${NEW_STOCK}`, ["inventory search finds the SKU", "Manage location quantity dialog opens", `saved; item header shows In stock ${NEW_STOCK} across 1 locations`], "04-inventory-adjusted.png", async (p) => {
    await p.goto(`${ADMIN}/app/inventory`);
    await p.getByPlaceholder("Search").fill(SKU);
    const row = p.locator("table tbody tr").filter({ hasText: SKU }).first();
    await expect(row).toBeVisible();
    await row.click();
    await expect(p.getByText("Manage locations")).toBeVisible();
    await p.locator("table tbody tr button[aria-haspopup=menu]").first().click();
    await p.getByRole("menuitem", { name: "Edit" }).click();
    const dlg = p.locator("[role=dialog]").last();
    await expect(dlg).toContainText("Manage location quantity");
    await dlg.locator("input[name=stocked_quantity]").fill(String(NEW_STOCK));
    await dlg.getByRole("button", { name: "Save" }).click();
    await expect(dlg).toBeHidden();
    await expect(p.locator("main")).toContainText(inStockHeader);
  });

  await step(5, "Verify the order and the stock level after a reload", [`order #${orderNumber} (reloaded) shows ${NEW_QTY}x and Order Total $200.00`, `inventory item (reloaded) shows In stock ${NEW_STOCK} in the header and in the location row`, `Admin API stocked_quantity is ${NEW_STOCK}`], "05-verified.png", async (p) => {
    await p.goto(`${ADMIN}/app/orders`);
    await orderRow().click();
    await expect(p.locator("main").getByText(`#${orderNumber}`, { exact: true }).first()).toBeVisible();
    await expect(p.locator("main")).toContainText(`${NEW_QTY}x`);
    await expect(p.locator("main")).toContainText("Order Total");
    await expect(p.locator("main")).toContainText("$200.00");
    await p.goto(`${ADMIN}/app/inventory/${itemId}`);
    await expect(p.locator("main")).toContainText(inStockHeader);
    await expect(p.locator("table tbody tr").first()).toContainText(String(NEW_STOCK));
    const after = await stockOf(itemId);
    notes.stock_after_flow = after;
    expect(after.stocked).toBe(NEW_STOCK);
  });

  await step(6, "Sign out and confirm admin URLs redirect to login", ["logout returns to /app/login", "/app/orders redirects to /app/login", "/app/inventory redirects to /app/login", "login form is shown"], "06-signed-out.png", async (p) => {
    await p.getByRole("button", { name: new RegExp(ADMIN_EMAIL) }).click();
    await p.getByRole("menuitem", { name: /Logout|Log out|Sign out/i }).click();
    await expect(p).toHaveURL(/\/app\/login/);
    await p.goto(`${ADMIN}/app/orders`);
    await expect(p).toHaveURL(/\/app\/login/);
    await p.goto(`${ADMIN}/app/inventory`);
    await expect(p).toHaveURL(/\/app\/login/);
    await expect(p.locator("input[name=password]")).toBeVisible();
  });

  await ctx.close();
});
