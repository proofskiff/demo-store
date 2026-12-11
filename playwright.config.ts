import { defineConfig, devices } from "@playwright/test";
import { WORKERS } from "./e2e/support/env";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: WORKERS,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 7_000 },
  outputDir: "test-results/artifacts",
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: process.env.PW_HTML_OUT || "playwright-report" }],
    ["json", { outputFile: process.env.PW_JSON_OUT || "test-results/results.json" }],
  ],
  use: {
    baseURL: process.env.STOREFRONT_URL || "http://localhost:8000",
    ...devices["Desktop Chrome"],
    trace: (process.env.PW_TRACE as "on" | "off" | undefined) || "on",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "meta", testMatch: /meta\/.*\.spec\.ts/, expect: { timeout: 1500 }, use: { trace: "off" } },
    {
      // Logs the seeded customers in once. Tracing is OFF so no credentials
      // or session cookies end up in a trace.
      name: "setup",
      testMatch: /auth\.setup\.ts/,
      use: { trace: "off", screenshot: "off", video: "off" },
    },
    {
      // Tax recalculation after an address change (guide 212 scenario 3). npx playwright test --project=tax
      name: "tax",
      testMatch: /tax\/.*\.spec\.ts/,
      dependencies: ["setup"],
      use: { trace: "off" },
    },
    {
      // Partial capture + retried refund (guide 226). npx playwright test --project=refund
      name: "refund",
      testMatch: /refund\/.*\.spec\.ts/,
      use: { trace: "off" },
    },
    ...(process.env.PW_SKIP_ADMIN === "1" ? [] : [
    {
      // Admin-portal flow (Job 760). Run on its own: npx playwright test --project=admin
      name: "admin",
      testMatch: /admin\/.*\.spec\.ts/,
      dependencies: ["setup"],
      use: { trace: "off" },
    }
    ]),
    {
      name: "journeys",
      testMatch: /journeys\/.*\.spec\.ts/,
      dependencies: ["setup"],
    },
  ],
});
