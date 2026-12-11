import { defineConfig } from '@playwright/test';
// App on :4200, mock Stripe on :4201 (different from payments-demo so both can run side by side).
export default defineConfig({
  testDir: 'e2e', workers: 1, retries: 0, timeout: 30000,
  reporter: [['list'], ['json', { outputFile: 'results/results.json' }]],
  use: { baseURL: 'http://127.0.0.1:4200', trace: 'retain-on-failure' },
  webServer: [
    { command: 'node mock-stripe/server.mjs', url: 'http://127.0.0.1:4201/__reset', reuseExistingServer: false },
    { command: 'node app/server.mjs', url: 'http://127.0.0.1:4200/health', reuseExistingServer: false,
      env: { STRIPE_API_BASE: 'http://127.0.0.1:4201', STRIPE_SECRET_KEY: 'sk_test_mock', DEFECT: process.env.DEFECT || '' } },
  ],
});
