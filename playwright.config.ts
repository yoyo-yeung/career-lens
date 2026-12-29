import { defineConfig, devices } from '@playwright/test';

const externalStaticUrl = process.env.CAREERLENS_TEST_URL;
const previewUrl = 'http://127.0.0.1:4173/career-lens/';

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL: externalStaticUrl ?? previewUrl,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'mobile',
      use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' },
    },
  ],
  ...(externalStaticUrl
    ? {}
    : {
        webServer: {
          command:
            (process.env.CAREERLENS_PREBUILT === '1'
              ? ''
              : 'npm run build && ') +
            'npm run preview -- --base /career-lens/ --host 127.0.0.1 --port 4173 --strictPort',
          url: previewUrl,
          timeout: 120_000,
          reuseExistingServer: false,
        },
      }),
});
