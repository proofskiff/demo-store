import { defineConfig, devices } from "@playwright/test";

// A ticket's approved cases plus its opted-in regression set: the portal + service checks and the checkout regression check,
// in one JSON report for make_seal.py. Tracing and video stay off so no session cookie or token reaches the evidence.
export default defineConfig({
  testDir: "./e2e",
  testMatch: /(portal-service|regression)\/.*\.spec\.ts/,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 150_000,
  expect: { timeout: 15_000 },
  outputDir: "test-results/regression-artifacts",
  reporter: [["list"], ["json", { outputFile: process.env.PW_JSON_OUT || "test-results/regression-results.json" }]],
  use: { baseURL: process.env.STOREFRONT_URL || "http://localhost:8000", ...devices["Desktop Chrome"], trace: "off", video: "off", screenshot: "off" },
});
