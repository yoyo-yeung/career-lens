import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
const defaultApp = "https://yoyo-yeung.github.io/career-lens/";
const app = new URL(process.env.CAREERLENS_APP_URL ?? defaultApp);
if (
  app.username ||
  app.password ||
  app.search ||
  app.hash ||
  !(
    app.protocol === "https:" ||
    (app.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(app.hostname))
  )
)
  throw new Error(
    "CAREERLENS_APP_URL must be a secure application URL or localhost.",
  );
app.hash = "capture";
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [react()],
  define: { __CAREERLENS_APP_URL__: JSON.stringify(app.href) },
  build: { outDir: "dist", emptyOutDir: true },
});
