import { createServer } from "vite";
import { chromium } from "playwright-core";
import path from "node:path";
import { existsSync } from "node:fs";
export const root = path.resolve(import.meta.dirname, "../..");
export const CHROME = process.env.CHROME_PATH ?? ["/usr/bin/google-chrome", "/opt/google/chrome/chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
/** Serves the engine sources through Vite and opens the harness in a real browser. */
export async function openHarness({ executablePath = CHROME } = {}) {
  const server = await createServer({ root, configFile: false, logLevel: "error", publicDir: "public", resolve: { alias: { "@": path.join(root, "src") } }, optimizeDeps: { include: ["mediabunny", "@mediabunny/aac-encoder", "zod"], exclude: [] }, server: { port: 0, host: "127.0.0.1" }, cacheDir: path.join(root, "node_modules/.vite-harness") });
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/tests/browser/harness.html`;
  const browser = await chromium.launch({ executablePath, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("[page]", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.error("[console]", m.text()); });
  await page.goto(url); await page.waitForFunction(() => "api" in window);
  return { page, close: async () => { await browser.close(); await server.close(); } };
}
