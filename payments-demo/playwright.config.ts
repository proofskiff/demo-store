import { defineConfig } from '@playwright/test';
// Default: app + mock Stripe. Set STRIPE_API_BASE=https://api.stripe.com and STRIPE_SECRET_KEY=sk_test_... to hit real test mode.
const live = !!process.env.STRIPE_API_BASE;
export default defineConfig({
  testDir: 'e2e', workers: 1, retries: 0, timeout: 30000,
  reporter: [['list'], ['json', { outputFile: 'results/results.json' }]],
  use: { baseURL: 'http://127.0.0.1:4100', trace: 'retain-on-failure' },
  webServer: [
    ...(live ? [] : [{ command: 'node mock-stripe/server.mjs', url: 'http://127.0.0.1:4101/__reset', reuseExistingServer: false }]),
    { command: 'node app/server.mjs', url: 'http://127.0.0.1:4100/health', reuseExistingServer: false,
      env: { STRIPE_API_BASE: process.env.STRIPE_API_BASE || 'http://127.0.0.1:4101', STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || 'sk_test_mock', DEFECT: process.env.DEFECT || '' } },
  ],
});
