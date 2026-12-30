// Unattended renderer. Opens the deployed /worker page in headless Chrome and lets it process queued jobs.
// Runs on GitHub Actions (.github/workflows/render.yml) or on any computer: APP_URL=... WORKER_SECRET=... npm run worker
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const { APP_URL, WORKER_SECRET, CHROME_PATH, MAX_JOBS = "3", VERCEL_BYPASS_SECRET } = process.env;
if (!APP_URL || !WORKER_SECRET) { console.error("Set APP_URL and WORKER_SECRET"); process.exit(2); }
const origin = new URL(APP_URL).origin;
if (!origin.startsWith("https://") && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin)) { console.error("APP_URL must use https"); process.exit(2); }
// Google Chrome, not Chromium: it reliably includes the H.264 encoder.
const executablePath = CHROME_PATH ?? ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"].find(existsSync);
if (!executablePath) { console.error("Google Chrome was not found. Set CHROME_PATH."); process.exit(2); }

const browser = await chromium.launch({ executablePath, headless: true });
let failed = true;
try {
  const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(0);
  if (VERCEL_BYPASS_SECRET) await page.route(`${origin}/**`, (r) => r.continue({ headers: { ...r.request().headers(), "x-vercel-protection-bypass": VERCEL_BYPASS_SECRET } }));
  page.on("console", (m) => { const t = m.text(); if (t.startsWith("[worker]") || m.type() === "error") console.log(t.slice(0, 500)); });
  page.on("pageerror", (e) => console.error("[page error]", e.message));
  const res = await page.goto(`${origin}/worker`, { waitUntil: "load", timeout: 60_000 });
  if (!res?.ok()) throw new Error(`${origin}/worker answered ${res?.status()}`);
  if (new URL(page.url()).origin !== origin) throw new Error("The app redirected to another site. Turn off Vercel deployment protection for production.");
  await page.waitForFunction(() => typeof window.startWorker === "function", null, { timeout: 60_000 });
  const report = await page.evaluate(([s, n]) => window.startWorker(s, n), [WORKER_SECRET, Number(MAX_JOBS)]);
  console.log(`Rendered ${report.rendered}, published ${report.published}`); for (const w of report.waiting ?? []) console.log(`Waiting for the next run: ${w}`); for (const e of report.errors) console.error(`Error: ${e}`); failed = !report.ok;
} catch (e) { console.error(`Error: ${e.message}`); } finally { await browser.close(); }
process.exit(failed ? 1 : 0);
