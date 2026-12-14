/**
 * Portal + service check (synthetic data only). Two approved ProofSkiff cases, one test each:
 *   PS_CASE_PORTAL  - a signed-in admin portal session shows the store's notebook product: title, Published, SKU.
 *   PS_CASE_SERVICE - the Admin API (bearer sign-in) and the public Store API return the same product, SKU and $100.00 price.
 * The case IDs come from the approved plan (the workflow passes them in); each test carries its ID as a ps-case annotation,
 * so make_seal.py can record a per-case outcome. Screenshots and a redacted API readback go to $PS_OUT.
 * No token, password or publishable key is written to the evidence.
 */
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const ROOT = path.resolve(__dirname, "../..");
const ADMIN = process.env.MEDUSA_ADMIN_URL || "http://localhost:9000";
const API = process.env.MEDUSA_BACKEND_URL || "http://127.0.0.1:9000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@proofskiff.test";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "demo-admin-password";
const OUT = path.resolve(ROOT, process.env.PS_OUT || "test-results/portal-service");
const SEED = JSON.parse(fs.readFileSync(path.join(ROOT, ".run/seed.json"), "utf8"));
const TITLE = "ProofSkiff Field Notebook";
const HANDLE = "proofskiff-field-notebook";
const SKU = "PS-NOTEBOOK-STD";
const PRICE = 100; // USD, as seeded

// The env var may name several approved cases (comma-separated): a ticket's own case and a regression case with the same check.
function caseId(name: string) {
  for (const id of (process.env[name] || "").split(",").map((x) => x.trim()).filter(Boolean))
    test.info().annotations.push({ type: "ps-case", description: id });
}
fs.mkdirSync(OUT, { recursive: true });

async function call(p: string, headers: Record<string, string> = {}, body?: unknown) {
  const res = await fetch(API + p, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : {} };
}

test("portal: signed-in admin sees the notebook product, Published, with its SKU", async ({ page }) => {
  caseId("PS_CASE_PORTAL");
  test.setTimeout(120_000);
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${ADMIN}/app/login`);
  await page.locator("input[name=email]").fill(ADMIN_EMAIL);
  await page.locator("input[name=password]").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page).not.toHaveURL(/login/);
  await expect(page.getByRole("link", { name: "Products" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(ADMIN_EMAIL) })).toBeVisible();
  await page.screenshot({ path: path.join(OUT, "01-portal-signed-in.png"), fullPage: true });

  await page.goto(`${ADMIN}/app/products`);
  const row = page.locator("table tbody tr").filter({ hasText: TITLE }).first();
  await expect(row).toBeVisible();
  await expect(row).toContainText("Published");
  await page.screenshot({ path: path.join(OUT, "02-portal-product-list.png"), fullPage: true });

  await page.goto(`${ADMIN}/app/products/${SEED.productId}`);
  const main = page.locator("main");
  await expect(main.getByText(TITLE).first()).toBeVisible();
  await expect(main).toContainText(SKU);
  await expect(main).toContainText("Published");
  await page.screenshot({ path: path.join(OUT, "03-portal-product-detail.png"), fullPage: true });

  // A reload in the same signed-in session still shows the product (the session is real, not a one-off render).
  await page.reload();
  await expect(main.getByText(TITLE).first()).toBeVisible();
  await expect(page).not.toHaveURL(/login/);
  fs.writeFileSync(path.join(OUT, "portal-readback.json"), JSON.stringify({
    signed_in_as: ADMIN_EMAIL, product_id: SEED.productId, title: TITLE, status_shown: "Published", sku_shown: SKU,
    pages: ["/app/login", "/app/products", `/app/products/${SEED.productId}`], data: "synthetic",
  }, null, 2));
});

test("service: Admin API and Store API return the same product, SKU and price", async () => {
  caseId("PS_CASE_SERVICE");
  const auth = await call("/auth/user/emailpass", {}, { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  expect(auth.status).toBe(200);
  const token = auth.json.token as string;
  expect(typeof token).toBe("string");

  const noAuth = await call(`/admin/products/${SEED.productId}`);
  expect(noAuth.status).toBe(401); // the service really requires sign-in

  const a = await call(`/admin/products/${SEED.productId}?fields=id,title,handle,status,*variants,*variants.prices`, { authorization: `Bearer ${token}` });
  expect(a.status).toBe(200);
  const prod = a.json.product;
  expect(prod.title).toBe(TITLE);
  expect(prod.handle).toBe(HANDLE);
  expect(prod.status).toBe("published");
  const v = prod.variants.find((x: { sku: string }) => x.sku === SKU);
  expect(v).toBeTruthy();
  const usd = v.prices.find((x: { currency_code: string }) => x.currency_code === "usd");
  expect(usd.amount).toBe(PRICE);

  const s = await call(`/store/products?handle=${HANDLE}&region_id=${SEED.regionId}&fields=id,title,*variants.calculated_price`, { "x-publishable-api-key": SEED.publishableKey });
  expect(s.status).toBe(200);
  const sp = s.json.products[0];
  expect(sp.id).toBe(prod.id);
  expect(sp.title).toBe(TITLE);
  expect(sp.variants[0].calculated_price.calculated_amount).toBe(PRICE);

  fs.writeFileSync(path.join(OUT, "service-readback.json"), JSON.stringify({
    admin_api: { unauthenticated_status: noAuth.status, status: a.status, id: prod.id, title: prod.title, handle: prod.handle, product_status: prod.status, sku: v.sku, usd_amount: usd.amount },
    store_api: { status: s.status, id: sp.id, title: sp.title, calculated_amount: sp.variants[0].calculated_price.calculated_amount, currency: sp.variants[0].calculated_price.currency_code },
    same_product: sp.id === prod.id, data: "synthetic", redacted: "admin token and publishable key are not recorded",
  }, null, 2));
});
