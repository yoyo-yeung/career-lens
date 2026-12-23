import { defineConfig } from "@playwright/test";
const baseURL =
  "http://127.0.0.1:4173" + (process.env.PAGES_BASE || "/career-lens/");
export default defineConfig({
  testDir: "tests",
  workers: 1,
  use: { baseURL },
  webServer: {
    command: "node scripts/serve-static.mjs",
    url: baseURL,
  },
  projects: [
    { name: "desktop" },
    { name: "mobile", use: { viewport: { width: 375, height: 812 } } },
  ],
});
