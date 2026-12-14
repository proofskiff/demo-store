import { defineConfig, devices } from "@playwright/test";

// Portal + service check only (e2e/portal-service). Tracing and video stay off so no session cookie or token reaches the evidence.
export default defineConfig({
  testDir: "./e2e/portal-service",
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  outputDir: "test-results/portal-service-artifacts",
  reporter: [["list"], ["json", { outputFile: process.env.PW_JSON_OUT || "test-results/portal-service-results.json" }]],
  use: { ...devices["Desktop Chrome"], trace: "off", video: "off", screenshot: "off" },
});
