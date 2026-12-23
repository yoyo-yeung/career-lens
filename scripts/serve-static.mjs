import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import process from "node:process";
import { URL } from "node:url";

// Test the built files with no SPA fallback or Vite development middleware.
const root = resolve("dist");
const base = process.env.PAGES_BASE || "/career-lens/";
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(
      new URL(request.url, "http://localhost").pathname,
    );
    if (!pathname.startsWith(base)) throw new Error("Outside site");
    const relative = pathname.slice(base.length);
    const file = resolve(
      root,
      relative.endsWith("/") || !relative ? relative + "index.html" : relative,
    );
    if (!file.startsWith(root + sep)) throw new Error("Outside site");
    const content = await readFile(file);
    response.writeHead(200, {
      "Content-Type": mime[extname(file)] || "application/octet-stream",
    });
    response.end(content);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
}).listen(4173, "127.0.0.1");
