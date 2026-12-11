import { defineConfig } from '@playwright/test';
const live = !!process.env.STRIPE_API_BASE;
// App on :4200, mock Stripe on :4201 (different from payments-demo so both can run side by side).
export default defineConfig({
  testDir: 'e2e', workers: 1, retries: 0, timeout: 30000,
  reporter: [['list'], ['json', { outputFile: 'results/results.json' }]],
  use: { baseURL: 'http://127.0.0.1:4200', trace: 'retain-on-failure' },
  webServer: [
    // Default: mock Stripe. Real test mode: set STRIPE_API_BASE=https://api.stripe.com, STRIPE_SECRET_KEY=sk_test_..., PRICE_FREE, PRICE_PRO (see live/).
    ...(live ? [] : [{ command: 'node mock-stripe/server.mjs', url: 'http://127.0.0.1:4201/__reset', reuseExistingServer: false }]),
    { command: 'node app/server.mjs', url: 'http://127.0.0.1:4200/health', reuseExistingServer: false,
      env: { STRIPE_API_BASE: process.env.STRIPE_API_BASE || 'http://127.0.0.1:4201', STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || 'sk_test_mock', DEFECT: process.env.DEFECT || '',
        PRICE_FREE: process.env.PRICE_FREE || '', PRICE_PRO: process.env.PRICE_PRO || '', DEMO_RUN_ID: process.env.DEMO_RUN_ID || '' } },
  ],
});
