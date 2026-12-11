/**
 * Setup project (tracing OFF): makes sure one test customer per worker exists
 * (documented Store API: /auth/customer/emailpass/register + POST
 * /store/customers), logs each one in through the storefront's sign-in form,
 * and saves the storage state to .auth/ (gitignored, never copied to evidence).
 */
import fs from "node:fs";
import path from "node:path";
import { test as setup, expect } from "@playwright/test";
import { field } from "./support/flows";
import { AUTH_DIR, BACKEND_URL, COUNTRY, CUSTOMER_PASSWORD, ROOT, WORKERS, customersFile, storageStatePath } from "./support/env";

const pk = () => JSON.parse(fs.readFileSync(path.join(ROOT, ".run", "seed.json"), "utf8")).publishableKey as string;

async function post(p: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(BACKEND_URL + p, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function ensureCustomer(email: string, firstName: string, lastName: string): Promise<string> {
  const key = { "x-publishable-api-key": pk() };
  const reg = await post("/auth/customer/emailpass/register", { email, password: CUSTOMER_PASSWORD });
  if (reg.status === 200) {
    const created = await post("/store/customers", { email, first_name: firstName, last_name: lastName }, { ...key, authorization: `Bearer ${reg.json.token}` });
    expect(created.status, JSON.stringify(created.json)).toBe(200);
  }
  const login = await post("/auth/customer/emailpass", { email, password: CUSTOMER_PASSWORD });
  expect(login.status).toBe(200);
  const me = await fetch(`${BACKEND_URL}/store/customers/me`, { headers: { ...key, authorization: `Bearer ${login.json.token}` } });
  expect(me.status).toBe(200);
  return (await me.json()).customer.id;
}

setup("log in one seeded customer per worker", async ({ browser }) => {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  const customers = [];
  for (let i = 0; i < WORKERS; i++) {
    const email = `buyer-${i}@proofskiff.test`;
    const firstName = "Buyer";
    const lastName = `Worker${i}`;
    const id = await ensureCustomer(email, firstName, lastName);

    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`/${COUNTRY}/account`);
    await field(page, "Email").fill(email);
    await field(page, "Password").fill(CUSTOMER_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText(/^Hello\b/).filter({ visible: true })).toHaveText(`Hello ${firstName}`);

    const state = await context.storageState();
    // Per-test cache id and cart: each test must start its own.
    state.cookies = state.cookies.filter((c) => !["_medusa_cache_id", "_medusa_cart_id"].includes(c.name));
    fs.writeFileSync(storageStatePath(i), JSON.stringify(state));
    await context.close();
    customers.push({ index: i, id, email, firstName, lastName });
  }
  fs.writeFileSync(customersFile, JSON.stringify(customers, null, 2));
});
