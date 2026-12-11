import fs from "node:fs";
import { test as base } from "@playwright/test";
import { customersFile, storageStatePath } from "./env";

export type SeededCustomer = { index: number; id: string; email: string; firstName: string; lastName: string };

/** Guest tests: fresh context, no login. */
export const test = base;

/**
 * Logged-in tests: reuse the storage state written by the setup project.
 * Each worker (parallelIndex) has its own customer, so orders placed by
 * parallel tests never mix in one customer's history.
 */
export const customerTest = base.extend<{ customer: SeededCustomer }>({
  storageState: async ({}, use, testInfo) => {
    await use(storageStatePath(testInfo.parallelIndex));
  },
  customer: async ({}, use, testInfo) => {
    const all: SeededCustomer[] = JSON.parse(fs.readFileSync(customersFile, "utf8"));
    const c = all.find((x) => x.index === testInfo.parallelIndex);
    if (!c) throw new Error(`no seeded customer for parallelIndex ${testInfo.parallelIndex}`);
    await use(c);
  },
});

export { expect } from "@playwright/test";
