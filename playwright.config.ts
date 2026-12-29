import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL: 'http://127.0.0.1:4173/career-lens/',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'mobile',
      use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' },
    },
  ],
  webServer: {
    command:
      'npm run build && npm run preview -- --base /career-lens/ --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/career-lens/',
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
