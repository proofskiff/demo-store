import { expect } from "@playwright/test";
import { CONTROL_URL } from "./env";

export type FaultSpec = {
  cartId?: string;
  orderId?: string;
  customerId?: string;
  customerEmail?: string;
  path: string;
  value?: unknown;
  removeWhere?: Record<string, unknown>;
  method?: string;
  urlIncludes?: string;
  note?: string;
};

export type ServedRecord = { request: number; method: string; url: string; at: string; before: unknown; after: unknown };

export type ServedReport = {
  id: string;
  served: boolean;
  servedCount: number;
  firstServed: ServedRecord | null;
  lastServed: ServedRecord | null;
  requests: unknown[];
};

/** Registers a fault on the demo fault proxy (scoped to one cart/order/customer). */
export async function registerFault(spec: FaultSpec): Promise<string> {
  const res = await fetch(`${CONTROL_URL}/faults`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(spec),
  });
  const body = await res.json();
  if (res.status !== 201) throw new Error(`registerFault failed: ${res.status} ${JSON.stringify(body)}`);
  return body.id;
}

export async function servedReport(id: string): Promise<ServedReport> {
  const res = await fetch(`${CONTROL_URL}/faults/served?id=${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`served report failed: ${res.status}`);
  return res.json();
}

/** Asserts the proxy actually served the altered value at least once. */
export async function expectFaultServed(id: string): Promise<ServedReport> {
  const report = await servedReport(id);
  expect(report.served, `fault ${id} was never served by the proxy`).toBe(true);
  return report;
}

export async function deleteFault(id: string) {
  await fetch(`${CONTROL_URL}/faults?id=${encodeURIComponent(id)}`, { method: "DELETE" });
}
