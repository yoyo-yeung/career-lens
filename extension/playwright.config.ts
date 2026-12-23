import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  workers: 1,
  outputDir: "./test-results",
  use: { trace: "retain-on-failure" },
});
