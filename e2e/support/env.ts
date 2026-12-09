import path from "node:path";

/** Fixed worker count. The setup project logs in one customer per worker. */
export const WORKERS = Number(process.env.PW_WORKERS || 4);

export const ROOT = path.resolve(__dirname, "../..");
export const AUTH_DIR = path.join(ROOT, ".auth");
export const COUNTRY = "us";
export const CONTROL_URL = process.env.FAULT_CONTROL_URL || "http://127.0.0.1:9101";
export const BACKEND_URL = process.env.MEDUSA_BACKEND_URL || "http://127.0.0.1:9000";

export const PRODUCT = {
  title: "ProofSkiff Field Notebook",
  searchTerm: "Field Notebook",
  price: "$100.00",
};
export const PROMO = { code: "SAVE10", discountedTotal: "$90.00" };

/** Throwaway password for customers of this disposable demo DB only. */
export const CUSTOMER_PASSWORD = process.env.DEMO_CUSTOMER_PASSWORD || "demo-customer-password";

export const storageStatePath = (i: number) => path.join(AUTH_DIR, `customer-${i}.storage-state.json`);
export const customersFile = path.join(AUTH_DIR, "customers.json");

export function uniqueEmail(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}@proofskiff.test`;
}
