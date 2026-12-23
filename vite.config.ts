import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";
export default defineConfig({
  base: process.env.PAGES_BASE || "/career-lens/",
  plugins: [react(), tailwind()],
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        emailRedirect: fileURLToPath(
          new URL("./email-redirect.html", import.meta.url),
        ),
      },
      output: { manualChunks: { charts: ["recharts"] } },
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "extension/src/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
  },
});
