import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";
export default defineConfig({
  base: process.env.PAGES_BASE || "/career-lens/",
  plugins: [react(), tailwind()],
  build: {
    rollupOptions: { output: { manualChunks: { charts: ["recharts"] } } },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "extension/src/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
  },
});
