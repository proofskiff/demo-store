/**
 * Guide 226 (synthetic data, API only): partial capture, then one refund that is retried after a lost response.
 *
 * A $75.00 order is authorized with Medusa's built-in test payment provider (pp_system_default), $47.25 is
 * captured, and a $12.40 refund is sent with a client-side idempotency key (the refund note). The first
 * response is thrown away (a lost response), the client retries the way a safe client should (read the
 * refunds first, resend only if none carries the key). Reads for the assertions go through the demo fault
 * proxy, like the storefront does.
 *
 * Expected: authorized $75.00, captured $47.25, refunded $12.40 in exactly 1 refund. The max refundable
 * amount is the captured amount ($47.25 - $12.40 = $34.85 left), not the authorization ($75.00).
 *
 * REFUND_MUTATION=authorized-as-captured : proxy rewrites the order read to report captured = $75.00.
 * REFUND_MUTATION=duplicate-refund       : proxy rewrites the order read to list the refund twice ($24.80).
 */
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { registerFault, expectFaultServed } from "../support/faults";
import { ROOT } from "../support/env";

const API = process.env.MEDUSA_BACKEND_URL || "http://127.0.0.1:9000";
const PROXY = process.env.FAULT_PROXY_URL || "http://127.0.0.1:9100";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@proofskiff.test";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "demo-admin-password";
const OUT = path.resolve(ROOT, process.env.REFUND_OUT || "test-results/refund");
const MUTATION = process.env.REFUND_MUTATION || "";
const HANDLE = "refund-fixture-mug";
const AUTH = 75.0, CAPTURE = 47.25, REFUND = 12.4;
const KEY = `idem-refund-${Date.now().toString(36)}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

async function api(base: string, method: string, p: string, body?: unknown, h: Record<string, string> = {}) {
  const res = await fetch(base + p, { method, headers: { "content-type": "application/json", ...h }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

const FIELDS = "id,total,*payment_collections,*payment_collections.payments,*payment_collections.payments.captures,*payment_collections.payments.refunds";
function summarize(order: any) {
  const pc = order.payment_collections[0];
  const pay = pc.payments[0];
  const sum = (xs: any[]) => r2((xs || []).reduce((s, x) => s + Number(x.amount), 0));
  return {
    authorized: Number(pc.amount), captured: Number(pc.captured_amount), refundedField: Number(pc.refunded_amount),
    captureRows: sum(pay.captures), refundRows: (pay.refunds || []).length, refundTotal: sum(pay.refunds),
    keyedRefunds: (pay.refunds || []).filter((x: any) => x.note === KEY).length,
    paymentId: pay.id as string,
  };
}

test("guide 226: partial capture shows captured amount; retried refund leaves exactly one refund", async () => {
  const token = (await api(API, "POST", "/auth/user/emailpass", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).token;
  const A = { authorization: `Bearer ${token}` };

  // Setup (synthetic): $75.00 product, free shipping, no tax region (shipping address in a country without tax setup).
  const pk = (await api(API, "GET", "/admin/api-keys?type=publishable", undefined, A)).api_keys[0].token as string;
  const S = { "x-publishable-api-key": pk };
  let prod = (await api(API, "GET", `/admin/products?handle=${HANDLE}&fields=id,*variants`, undefined, A)).products[0];
  if (!prod) {
    const store = (await api(API, "GET", "/admin/stores?fields=default_sales_channel_id", undefined, A)).stores[0];
    const profile = (await api(API, "GET", "/admin/shipping-profiles", undefined, A)).shipping_profiles.find((p: any) => p.type === "default");
    prod = (await api(API, "POST", "/admin/products", {
      title: "Refund Fixture Mug", handle: HANDLE, status: "published", shipping_profile_id: profile.id,
      sales_channels: [{ id: store.default_sales_channel_id }], options: [{ title: "Edition", values: ["Standard"] }],
      variants: [{ title: "Standard", sku: "PS-REFUND-MUG", manage_inventory: false, options: { Edition: "Standard" }, prices: [{ currency_code: "usd", amount: AUTH }] }],
    }, A)).product;
  }
  const region = (await api(API, "GET", "/store/regions", undefined, S)).regions.find((r: any) => r.currency_code === "usd");
  const variantId = prod.variants[0].id;

  let cart = (await api(API, "POST", "/store/carts", { region_id: region.id, email: "refund-test@proofskiff.test" }, S)).cart;
  cart = (await api(API, "POST", `/store/carts/${cart.id}/line-items`, { variant_id: variantId, quantity: 1 }, S)).cart;
  cart = (await api(API, "POST", `/store/carts/${cart.id}`, { shipping_address: { first_name: "Test", last_name: "Shopper", address_1: "1 Test St", city: "Austin", province: "tx", postal_code: "78701", country_code: "us" } }, S)).cart;
  const opts = (await api(API, "GET", `/store/shipping-options?cart_id=${cart.id}`, undefined, S)).shipping_options;
  const free = opts.find((o: any) => Number(o.amount) === 0) || opts[0];
  await api(API, "POST", `/store/carts/${cart.id}/shipping-methods`, { option_id: free.id }, S);
  const pcol = (await api(API, "POST", "/store/payment-collections", { cart_id: cart.id }, S)).payment_collection;
  await api(API, "POST", `/store/payment-collections/${pcol.id}/payment-sessions`, { provider_id: "pp_system_default" }, S);
  const done = await api(API, "POST", `/store/carts/${cart.id}/complete`, {}, S);
  expect(done.type, "cart completes into an order").toBe("order");
  const orderId = done.order.id as string;

  // Mutation faults (registered before the reads that the assertions use).
  const direct = async () => summarize((await api(API, "GET", `/admin/orders/${orderId}?fields=${FIELDS}`, undefined, A)).order);
  const faultIds: string[] = [];
  const before = await direct();
  expect(before.authorized, "authorization amount").toBe(AUTH);

  // Capture $47.25 (partial).
  await api(API, "POST", `/admin/payments/${before.paymentId}/capture`, { amount: CAPTURE }, A);

  // Refund $12.40 with a lost response, then a safe retry.
  const send = () => api(API, "POST", `/admin/payments/${before.paymentId}/refund`, { amount: REFUND, note: KEY }, A);
  await send(); // response discarded: the client never sees it
  let sends = 1;
  const mid = await direct();
  if (mid.keyedRefunds === 0) { await send(); sends++; }   // retry only if the key is not on a saved refund
  expect(sends, "retry saw the first refund and did not resend").toBe(1);

  if (MUTATION === "authorized-as-captured") {
    faultIds.push(await registerFault({ orderId, path: "order.payment_collections.0.captured_amount", value: AUTH, note: "reports authorized amount as captured" }));
  }
  if (MUTATION === "duplicate-refund") {
    const raw = (await api(API, "GET", `/admin/orders/${orderId}?fields=${FIELDS}`, undefined, A)).order.payment_collections[0].payments[0].refunds;
    faultIds.push(await registerFault({ orderId, path: "order.payment_collections.0.payments.0.refunds", value: [...raw, ...raw.map((x: any) => ({ ...x, id: x.id + "_dup" }))], note: "refund listed twice" }));
    faultIds.push(await registerFault({ orderId, path: "order.payment_collections.0.refunded_amount", value: r2(REFUND * 2), note: "refunded total doubled" }));
  }

  // Read the order the way the storefront does (through the proxy).
  const seen = summarize((await api(PROXY, "GET", `/admin/orders/${orderId}?fields=${FIELDS}`, undefined, A)).order);
  const served = [] as unknown[];
  for (const id of faultIds) served.push((await expectFaultServed(id)).lastServed);

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "result.json"), JSON.stringify({ mutation: MUTATION || "none", orderId, key: KEY, refundSends: sends, expected: { authorized: AUTH, captured: CAPTURE, refunds: 1, refunded: REFUND, refundableLeft: r2(CAPTURE - REFUND) }, observed: seen, served }, null, 2));

  expect(seen.authorized, "authorized amount").toBe(AUTH);
  expect(seen.captured, `captured amount shows ${CAPTURE.toFixed(2)}, not the authorized ${AUTH.toFixed(2)}`).toBe(CAPTURE);
  expect(seen.captureRows, "sum of capture rows").toBe(CAPTURE);
  expect(seen.refundRows, "number of refunds after the retried $12.40 refund").toBe(1);
  expect(seen.refundTotal, "total of refund rows").toBe(REFUND);
  expect(seen.refundedField, "refunded_amount").toBe(REFUND);
  expect(r2(seen.captured - seen.refundedField), "remaining refundable = captured - refunded").toBe(r2(CAPTURE - REFUND));
});
