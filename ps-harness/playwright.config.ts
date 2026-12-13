import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: /t1-t2\.spec\.ts/,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  reporter: [["list"], ["json", { outputFile: process.env.PW_JSON_OUT || "results.json" }]],
  use: { baseURL: "http://localhost:8000", ...devices["Desktop Chrome"] },
});
