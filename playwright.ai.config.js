import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'ai-authored', retries: 0, workers: 1,
  reporter: [['list'], ['json', { outputFile: process.env.PW_JSON || 'test-results/report.json' }]],
  outputDir: process.env.PW_OUT || 'test-results/artifacts',
  use: { baseURL: 'http://127.0.0.1:3000', screenshot: 'on', trace: 'retain-on-failure' },
  webServer: { command: 'node server.js', url: 'http://127.0.0.1:3000/checkout', reuseExistingServer: false },
});
