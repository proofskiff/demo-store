// ProofSkiff trusted harness (job 3541). Pinned by full SHA; the product under test cannot change these assertions.
// Synthetic data only. No model calls.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BACKEND = "http://127.0.0.1:9000";
const DUP = "http://127.0.0.1:9200"; // the product's retry path (fixture/retry-dup-proxy.mjs) in front of the backend
const EVID = process.env.PS_EVIDENCE_DIR || "ps-evidence";
const seed = JSON.parse(fs.readFileSync(process.env.PS_SEED_JSON || ".run/seed.json", "utf8"));
const PK = seed.publishableKey as string;

async function call(base: string, method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + p, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status}: ${text.slice(0, 300)}`);
  return json;
}
const store = (base: string, m: string, p: string, b?: unknown) => call(base, m, p, b, { "x-publishable-api-key": PK });
async function adminToken() {
  return (await call(BACKEND, "POST", "/auth/user/emailpass", { email: process.env.ADMIN_EMAIL || "admin@proofskiff.test", password: process.env.ADMIN_PASSWORD || "demo-admin-password" })).token as string;
}
const adm = (t: string, m: string, p: string, b?: unknown) => call(BACKEND, m, p, b, { authorization: `Bearer ${t}` });
const save = (name: string, data: unknown) => { fs.mkdirSync(EVID, { recursive: true }); fs.writeFileSync(path.join(EVID, name), JSON.stringify(data, null, 2)); };
const ADDR = { first_name: "Synthetic", last_name: "Shopper", address_1: "1 Demo Street", city: "Austin", province: "TX", postal_code: "78701", country_code: "us" };

/** Independent read-only order query scoped to the shopper email, through the admin API on the backend itself. */
async function ordersFor(t: string, email: string) {
  const r = await adm(t, "GET", "/admin/orders?limit=200&order=-created_at&fields=id,display_id,email,total");
  return (r.orders as any[]).filter((o) => o.email === email).map((o) => ({ id: o.id, display_id: o.display_id, total: o.total }));
}

async function readyCart(base: string, email: string, lines: { variant_id: string; quantity: number }[]) {
  const { cart } = await store(base, "POST", "/store/carts", { region_id: seed.regionId, email });
  for (const l of lines) await store(base, "POST", `/store/carts/${cart.id}/line-items`, l);
  await store(base, "POST", `/store/carts/${cart.id}`, { shipping_address: ADDR, billing_address: ADDR });
  await store(base, "POST", `/store/carts/${cart.id}/shipping-methods`, { option_id: seed.shippingOptionId });
  const { payment_collection } = await store(base, "POST", "/store/payment-collections", { cart_id: cart.id });
  await store(base, "POST", `/store/payment-collections/${payment_collection.id}/payment-sessions`, { provider_id: "pp_system_default" });
  return cart.id as string;
}

test("T1 retried payment leaves exactly one order", async () => {
  test.info().annotations.push({ type: "ps-case", description: "T1" });
  const t = await adminToken();
  const email = `t1-${Date.now().toString(36)}@proofskiff.test`;
  const { product } = await adm(t, "GET", `/admin/products/${seed.productId}?fields=*variants`);
  const cartId = await readyCart(DUP, email, [{ variant_id: product.variants[0].id, quantity: 1 }]);

  // First submission: the backend saves the order, the shopper's response is suppressed.
  let firstFailed = false;
  try { await store(DUP, "POST", `/store/carts/${cartId}/complete`); } catch { firstFailed = true; }
  const before = await ordersFor(t, email);
  // Retry of the same checkout and logical payment.
  let retry: any = null;
  try { retry = await store(DUP, "POST", `/store/carts/${cartId}/complete`); } catch (e) { retry = { error: String(e) }; }
  const after = await ordersFor(t, email);
  const log = await (await fetch("http://127.0.0.1:9200/__ps/log")).json() as any[];
  const submissions = log.filter((r) => r.cart_id === cartId && r.kind === "complete");
  save("t1-readback.json", { case_id: "T1", email, first_submission_failed_for_shopper: firstFailed, orders_before_retry: before, orders_after_retry: after, submission_records: submissions, retry_status: retry?.type ?? retry?.error, expected: 1, observed: after.length });

  expect(firstFailed, "first submission should look failed to the shopper").toBe(true);
  expect(before.length, "one order is saved before the retry").toBe(1);
  expect(submissions.length, "retry reached the backend path for the same checkout").toBe(2);
  expect(after.length, `expected 1 order for the retried payment, observed ${after.length}`).toBe(1);
});

test("T2 cart total equals line items plus tax", async ({ page, context }) => {
  test.info().annotations.push({ type: "ps-case", description: "T2" });
  const t = await adminToken();
  const run = Date.now().toString(36);
  const { stores } = await adm(t, "GET", "/admin/stores?fields=default_sales_channel_id");
  const { shipping_profiles } = await adm(t, "GET", "/admin/shipping-profiles");
  const mk = async (n: string) => (await adm(t, "POST", "/admin/products", {
    title: `PS fixture line ${n} ${run}`, handle: `ps-fixture-${n}-${run}`, status: "published", shipping_profile_id: shipping_profiles[0].id,
    sales_channels: [{ id: stores[0].default_sales_channel_id }], options: [{ title: "Edition", values: ["Std"] }],
    variants: [{ title: "Std", sku: `PS-FIX-${n}-${run}`, manage_inventory: false, options: { Edition: "Std" }, prices: [{ currency_code: "usd", amount: 50 }] }],
  })).product;
  const [a, b] = [await mk("a"), await mk("b")];
  try {
    await adm(t, "POST", "/admin/tax-regions", { country_code: "us", provider_id: "tp_system", default_tax_rate: { name: "PS fixture 8%", code: "ps-fixture-8", rate: 8 } });
  } catch (e) {
    await adm(t, "POST", "/admin/tax-regions", { country_code: "us", default_tax_rate: { name: "PS fixture 8%", code: "ps-fixture-8", rate: 8 } });
  }
  const email = `t2-${run}@proofskiff.test`;
  const { cart: c0 } = await store(BACKEND, "POST", "/store/carts", { region_id: seed.regionId, email });
  for (const p of [a, b]) await store(BACKEND, "POST", `/store/carts/${c0.id}/line-items`, { variant_id: p.variants[0].id, quantity: 1 });
  await store(BACKEND, "POST", `/store/carts/${c0.id}`, { shipping_address: ADDR, billing_address: ADDR });
  await store(BACKEND, "POST", `/store/carts/${c0.id}/shipping-methods`, { option_id: seed.shippingOptionId });
  const { cart } = await store(BACKEND, "GET", `/store/carts/${c0.id}?fields=*items,total,subtotal,tax_total,shipping_total,discount_total,item_subtotal`);
  const cents = (n: number) => Math.round(Number(n) * 100);
  const lines = cart.items.map((i: any) => cents(i.unit_price * i.quantity));
  const api = { lines_cents: lines, tax_cents: cents(cart.tax_total), shipping_cents: cents(cart.shipping_total), discount_cents: cents(cart.discount_total), total_cents: cents(cart.total) };

  await context.addCookies([{ name: "_medusa_cart_id", value: c0.id, url: "http://localhost:8000" }]);
  await page.goto("/us/cart");
  await expect(page.getByRole("heading", { name: "Summary", exact: true })).toBeVisible();
  const totalText = await page.getByText(/^Total\s*\$[\d,]+\.\d\d$/).filter({ visible: true }).first().innerText().catch(() => "");
  await page.screenshot({ path: path.join(EVID, "t2-cart.png") }).catch(() => {});
  const ui_cents = Math.round(parseFloat(totalText.replace(/[^0-9.]/g, "")) * 100);
  save("t2-readback.json", { case_id: "T2", email, cart_id: c0.id, api, ui_total_text: totalText, ui_total_cents: ui_cents, expected: { lines: [5000, 5000], tax: 800, shipping: 0, discount: 0, total: 10800 } });

  expect(lines).toEqual([5000, 5000]);
  expect(api.tax_cents).toBe(800);
  expect(api.shipping_cents).toBe(0);
  expect(api.discount_cents).toBe(0);
  expect(api.total_cents).toBe(10800);
  expect(ui_cents).toBe(10800);
});
