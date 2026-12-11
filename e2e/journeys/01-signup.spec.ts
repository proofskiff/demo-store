import { test } from "../support/fixtures";
import { COUNTRY, CUSTOMER_PASSWORD, uniqueEmail } from "../support/env";
import { expectSignedIn } from "../support/checks";
import { field } from "../support/flows";
import { deleteFault, expectFaultServed, registerFault, type FaultSpec } from "../support/faults";
import { expectCheckRejects, recordTwinProof } from "../support/twin";
import type { Page } from "@playwright/test";

async function signUp(page: Page, who: { firstName: string; lastName: string; email: string }) {
  await page.goto(`/${COUNTRY}/account`);
  await page.getByRole("button", { name: "Join us", exact: true }).click();
  await field(page, "First name").fill(who.firstName);
  await field(page, "Last name").fill(who.lastName);
  await field(page, "Email").fill(who.email);
  await field(page, "Password").fill(CUSTOMER_PASSWORD);
  await page.getByRole("button", { name: "Join", exact: true }).click();
}

// Tracing is off for this file: a trace would record the typed password.
// Evidence for journey 1 is the final-state screenshot and the twin proof.
test.use({ trace: "off" });

test.describe("Journey 1: sign-up", () => {
  test("a new visitor signs up and lands on their account page", async ({ page }, testInfo) => {
    const who = { firstName: "Ada", lastName: "Signup", email: uniqueEmail("signup") };
    await signUp(page, who);
    await expectSignedIn(page, who);
    await page.screenshot({ path: testInfo.outputPath("final-state.png"), fullPage: true });
  });

  test("twin: a served wrong first name makes expectSignedIn reject", async ({ page }, testInfo) => {
    const who = { firstName: "Ada", lastName: "Signup", email: uniqueEmail("signup-twin") };
    const fault: FaultSpec = { customerEmail: who.email, path: "customer.first_name", value: "Mallory", urlIncludes: "/store/customers/me", note: "J1 twin" };
    const id = await registerFault(fault);
    try {
      await signUp(page, who);
      const { received, rejection } = await expectCheckRejects(() => expectSignedIn(page, who), /^Hello Mallory$/);
      const served = await expectFaultServed(id);
      await recordTwinProof(testInfo, { journey: "01-signup", check: "expectSignedIn(page, { firstName: 'Ada', email })", fault, served, received, rejection });
    } finally {
      await deleteFault(id);
    }
  });
});
