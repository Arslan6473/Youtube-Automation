// Full-stack test against a production build: sign-up, story, browser render, OAuth, upload with faults, cron, unattended worker.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { CHROME } from "../browser/lib.mjs";
import { keys, root, sql, startGateway, startGoogle, startSupabase, stopContainers } from "./services.mjs";

const APP = "http://localhost:3111", OWNER = "owner@example.com", PASS = "correct-horse-battery", shots = `${root}/tests/output/screens`; mkdirSync(shots, { recursive: true });
const env = { ...process.env, NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: keys.url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: keys.anon, SUPABASE_SECRET_KEY: keys.service, APP_URL: APP, TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"), CRON_SECRET: "cron-secret-cron-secret", WORKER_SECRET: "worker-secret-worker-secret", GOOGLE_CLIENT_ID: "e2e", GOOGLE_CLIENT_SECRET: "e2e-google-secret", ALLOWED_EMAILS: `${OWNER},second@example.com`, TEST_GOOGLE_BASE_URL: keys.google };
for (const k of ["GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY", "GITHUB_REPO", "GITHUB_DISPATCH_TOKEN"]) delete env[k];
const cleanup = []; let browser, failed = true, log = "";
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log(`  ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`); };
const worker = () => new Promise((r) => { const p = spawn("node", ["worker/render.mjs"], { cwd: root, env: { ...env, CHROME_PATH: CHROME } }); let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; }); p.on("close", (code) => r({ code, out })); });
const status = (id) => sql(`select status from episodes where id='${id}'`);
const poll = async (fn, want, ms = 150_000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = fn(); if (v === want) return; await new Promise((r) => setTimeout(r, 1000)); } throw new Error(`Expected ${want}, still ${v}. Errors: ${sql("select coalesce(string_agg(message, ' | '), '') from generation_logs where level <> 'info'")}`); };

try {
  console.log("Starting services"); await startSupabase(); cleanup.push(stopContainers);
  const gw = await startGateway(); cleanup.push(gw.close); const google = await startGoogle(); cleanup.push(google.close);
  if (!process.argv.includes("--no-build")) { console.log("Building"); execFileSync("npx", ["next", "build"], { cwd: root, env, stdio: ["ignore", "ignore", "inherit"] }); }
  const app = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", "3111"], { cwd: root, env, stdio: ["ignore", "ignore", "pipe"] }); app.stderr.on("data", (d) => { log += d; }); cleanup.push(() => app.kill());
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${APP}/login`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } }), page = await ctx.newPage(), problems = []; page.setDefaultTimeout(20_000);
  page.on("pageerror", (e) => problems.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && !/status of 4\d\d/.test(m.text())) problems.push(m.text()); });
  const post = (p, url, body, method = "POST") => p.evaluate(async ([u, b, m]) => { const r = await fetch(u, { method: m, headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => null) }; }, [url, body, method]);
  const shot = (n) => page.screenshot({ path: `${shots}/${n}.png`, fullPage: true });
  let first, uid, ch1, ch2;

  await step("pages and APIs are closed to visitors", async () => {
    await page.goto(`${APP}/dashboard`); assert.match(page.url(), /\/login$/); await shot("login");
    assert.equal((await post(page, "/api/episodes/generate", {})).status, 401);
    assert.equal((await fetch(`${APP}/api/cron/daily`)).status, 401); assert.equal((await fetch(`${APP}/api/cron/daily`, { headers: { authorization: "Bearer undefined" } })).status, 401);
    assert.equal((await fetch(`${APP}/api/worker`, { method: "POST", headers: { authorization: "Bearer nope" }, body: "{}" })).status, 401);
  });
  await step("only allowlisted emails can sign up, then the starter cast appears", async () => {
    await page.getByRole("button", { name: "Create account" }).click(); await page.getByLabel("Email").fill("stranger@example.com"); await page.getByLabel("Password").fill(PASS); await page.getByRole("button", { name: "Create account" }).click(); await page.getByText("This dashboard is private").waitFor();
    await page.getByLabel("Email").fill(OWNER); await page.getByRole("button", { name: "Create account" }).click(); await page.waitForURL(/dashboard/); await page.getByText("No episodes yet").waitFor(); await shot("dashboard-empty");
    uid = sql(`select id from auth.users where email='${OWNER}'`); await page.goto(`${APP}/characters`); assert.equal(await page.locator("main li svg").count(), 7); await shot("characters");
  });
  await step("cross-site writes are refused", async () => { const c = (await ctx.cookies()).map((x) => `${x.name}=${x.value}`).join("; "); for (const origin of ["https://evil.test", undefined]) assert.equal((await fetch(`${APP}/api/automation`, { method: "PATCH", headers: { cookie: c, "content-type": "application/json", ...(origin ? { origin } : {}) }, body: "{}" })).status, 403); });
  await step("a character edit is saved and redrawn", async () => { await page.getByRole("link", { name: /Bilal/ }).click(); await page.getByLabel("Outfit").waitFor(); await page.getByRole("button", { name: "Glasses", exact: true }).click(); await page.getByRole("button", { name: "Save character" }).click(); await page.getByText("New episodes use this version").waitFor(); await shot("character-editor"); assert.match(sql(`select appearance->>'accessories' from characters where slug='bilal' and user_id='${uid}'`), /glasses/); });
  await step("an AI provider is added, tested and its key encrypted", async () => { await page.goto(`${APP}/providers`); await page.getByLabel("API key").fill("e2e-gemini-key"); await page.getByRole("button", { name: "Add and test" }).click(); await page.getByText("Provider added and tested").waitFor(); await page.getByRole("heading", { name: "1. Google Gemini" }).waitFor(); await shot("providers"); const c = sql("select ciphertext from user_secrets"); assert.match(c, /^v1\./); assert.ok(!c.includes("gemini-key")); });
  await step("settings save; automatic mode is refused without a renderer", async () => { ch1 = sql(`select id from channels where user_id='${uid}'`); await page.goto(`${APP}/audio`); await page.getByLabel("Voice provider").selectOption("babble"); await page.getByRole("button", { name: "Save audio settings" }).click(); await page.getByText("Saved for every future render").waitFor(); assert.equal((await post(page, "/api/automation", { enabled: true }, "PATCH")).status, 400); const r = await post(page, "/api/automation", { channelId: ch1, enabled: true, mode: "automatic" }, "PATCH"); assert.equal(r.status, 409); assert.match(r.body.error, /cloud renderer/); });
  await step("a story is generated, with a bad draft repaired", async () => { await page.goto(`${APP}/generate`); await shot("generate"); await page.getByRole("button", { name: "Generate episode" }).click(); await page.waitForURL(/\/episodes\/[0-9a-f-]{36}/); first = page.url().split("/").pop(); assert.match(sql("select string_agg(message,'|') from generation_logs where level='warn'"), /draft 1 rejected/); assert.equal(sql(`select count(*) from episode_scenes where episode_id='${first}'`), "2"); });
  await step("the browser renders it and the server verifies the file", async () => { await page.waitForTimeout(6000); await shot("episode-rendering"); await poll(() => status(first), "awaiting_approval"); await page.getByRole("button", { name: "Approve and publish" }).waitFor(); const r = JSON.parse(sql(`select video_report from episodes where id='${first}'`)); assert.deepEqual([r.container, r.videoCodec, r.audioCodec, r.width, r.height], ["MP4", "avc", "aac", 1080, 1920]); await page.reload(); await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1); await shot("episode-approval"); });
  await step("publishing without a channel is refused", async () => { assert.equal((await post(page, `/api/episodes/${first}/action`, { action: "approve" })).status, 409); assert.equal(status(first), "awaiting_approval"); });
  await step("YouTube connects, and a forged callback does not", async () => { await page.goto(`${APP}/api/youtube/callback?code=x&state=forged.state`); await page.getByText("sign-in link expired").waitFor(); await page.getByRole("button", { name: "Connect YouTube channel" }).click(); await page.getByText("Connected to Test Toons").waitFor(); await shot("youtube"); assert.ok(!sql("select string_agg(ciphertext,'') from user_secrets").includes("rt-super-secret")); assert.equal((await post(page, "/api/youtube", { channelId: ch1, publicEnabled: true }, "PATCH")).status, 409); });
  await step("the first channel still uploads with its pre-migration token", async () => {
    // Before channels, the refresh token was saved under ref '' with its encryption bound to that ref. Save it that way, with the app's own encrypt(); the upload below must still work and move it under the channel.
    ch1 = sql(`select id from channels where user_id='${uid}'`); const { encrypt } = await google.load("/src/server/crypto.ts");
    sql(`delete from user_secrets where kind='youtube_refresh_token'; insert into user_secrets (user_id, kind, ref, ciphertext) values ('${uid}', 'youtube_refresh_token', '', '${encrypt("rt-super-secret", `${uid}:youtube_refresh_token:`, env.TOKEN_ENCRYPTION_KEY)}')`);
    assert.equal(sql("select string_agg(ref, ',') from user_secrets where kind='youtube_refresh_token'"), "");
  });
  await step("upload survives a 503 and a lost final reply, creating exactly one private video", async () => {
    google.state.faults = ["503", null, null, "lost-reply", "lost-reply"]; const stored = [...gw.files].find(([k]) => k.endsWith(".mp4"))[1].body, chunks = Math.ceil(stored.length / 8388608); google.state.faults = ["503", ...Array(chunks - 1).fill(null), "lost-reply"];
    await page.goto(`${APP}/episodes/${first}`); await page.getByRole("button", { name: "Approve and publish" }).click(); await poll(() => status(first), "published", 120_000);
    assert.equal(google.state.videos.length, 1); const v = google.state.videos[0]; assert.equal(v.sha, createHash("sha256").update(stored).digest("hex")); assert.equal(v.status.privacyStatus, "private"); assert.equal(v.status.selfDeclaredMadeForKids, false); assert.match(v.snippet.description, /#Shorts/); assert.equal(sql("select count(*) from user_secrets where kind='upload_session'"), "0"); assert.equal(sql("select string_agg(ref, ',') from user_secrets where kind='youtube_refresh_token'"), ch1, "the pre-migration token was not moved to the first channel"); // The file is removed just after the status turns published, so wait for it rather than racing it.
    await poll(() => sql(`select coalesce(video_path,'gone') from episodes where id='${first}'`), "gone", 15_000); await poll(() => [...gw.files.keys()].some((k) => k.endsWith(".mp4")), false, 15_000);
    assert.equal((await post(page, `/api/episodes/${first}/action`, { action: "approve" })).status, 409); await page.reload(); await page.getByText("shorts/vid1").waitFor(); await page.getByText("Removed from storage after publishing").waitFor(); await shot("episode-published");
  });
  await step("another account cannot see or touch the episode", async () => { const c2 = await browser.newContext(), p2 = await c2.newPage(); await p2.goto(`${APP}/login`); assert.equal((await post(p2, "/api/auth/signin", { mode: "signup", email: "second@example.com", password: PASS })).status, 200); assert.equal((await p2.goto(`${APP}/episodes/${first}`)).status(), 404); for (const [u, b, m] of [[`/api/episodes/${first}/action`, { action: "rerender" }, "POST"], [`/api/episodes/${first}`, {}, "DELETE"]]) assert.equal((await post(p2, u, b, m)).status, 404); await c2.close(); });
  await step("public publishing unlocks after the private test; daily automation turns on", async () => { assert.equal((await post(page, "/api/youtube", { channelId: ch1, publicEnabled: true }, "PATCH")).status, 200); await page.goto(`${APP}/automation`); await page.getByRole("switch", { name: "Make one episode every day" }).click(); await page.getByRole("button", { name: "Save settings" }).click(); await page.getByText("Settings saved").or(page.locator('[role=switch][aria-checked=true]').first()).first().waitFor(); await poll(() => sql(`select enabled from channels where id='${ch1}'`), "t", 10_000); await shot("automation"); });
  await step("the cron creates one episode per day however often it fires", async () => { const hit = async () => (await fetch(`${APP}/api/cron/daily`, { headers: { authorization: "Bearer cron-secret-cron-secret" } })).json(); const [a, b] = await Promise.all([hit(), hit()]), c = await hit(); assert.equal(a.created + b.created + c.created, 1, JSON.stringify([a, b, c])); assert.equal(sql("select count(*) from episodes where origin='scheduled'"), "1"); });
  await step("the unattended worker renders it and waits for approval", async () => { const r = await worker(); assert.equal(r.code, 0, r.out); assert.match(r.out, /Rendered 1, published 0/); assert.equal(sql("select status from episodes where origin='scheduled'"), "awaiting_approval"); await page.goto(`${APP}/dashboard`); await page.getByText("Ready", { exact: true }).waitFor(); await shot("dashboard"); });
  await step("automatic mode unlocks, then renders and schedules a public video alone", async () => {
    const id = sql("select id from episodes where origin='scheduled'"); assert.equal((await post(page, `/api/episodes/${id}`, {}, "DELETE")).status, 200); assert.equal((await post(page, "/api/automation", { channelId: ch1, mode: "automatic" }, "PATCH")).status, 200);
    google.state.faults = Array(9).fill("lost-everything"); // the last chunk is stored, then both the reply and the session vanish
    const r = await worker(); google.state.faults = []; assert.equal(r.code, 0, r.out); assert.match(r.out, /Rendered 1, published 1/); const v = google.state.videos.at(-1); assert.equal(google.state.videos.length, 2); assert.equal(v.status.privacyStatus, "private"); assert.equal(Date.parse(v.status.publishAt), Date.parse(sql("select publish_at from episodes where origin='scheduled'"))); const again = await worker(); assert.match(again.out, /Rendered 0, published 0/); assert.equal(google.state.videos.length, 2);
  });
  await step("a revoked or unreadable Google connection fails clearly and asks to reconnect", async () => {
    const reset = () => sql(`update episodes set status='awaiting_approval', error=null, video_path='placeholder.mp4' where id='${first}'; delete from publishing_jobs where episode_id='${first}'; update youtube_accounts set status='connected'`);
    const attempt = async () => { reset(); const r = await post(page, `/api/episodes/${first}/action`, { action: "approve" }); await post(page, `/api/publishing/${r.body.publishingJobId}/step`, {}); assert.equal(status(first), "failed"); assert.equal(sql("select status from youtube_accounts"), "reauth_required"); };
    google.state.revoked = true; await attempt(); google.state.revoked = false;
    const keep = sql("select ciphertext from user_secrets where kind='youtube_refresh_token'"); sql("update user_secrets set ciphertext=(select ciphertext from user_secrets where kind='ai_api_key') where kind='youtube_refresh_token'"); await attempt(); assert.match(sql(`select error from episodes where id='${first}'`), /Reconnect your channel/);
    sql(`update user_secrets set ciphertext='${keep}' where kind='youtube_refresh_token'`); await page.goto(`${APP}/youtube`); await page.getByRole("button", { name: "Reconnect" }).click(); await page.getByText("Connected to Test Toons").waitFor(); assert.equal(google.state.videos.length, 2);
    sql(`update episodes set status='published', error=null, failed_stage=null, video_path=null where id='${first}'`);
  });
  await step("a second channel gets its own Google keys and YouTube account", async () => {
    const made = await post(page, "/api/channels", { name: "Tech test", kind: "comedy" }); assert.equal(made.status, 200, JSON.stringify(made.body)); ch2 = made.body.id;
    assert.equal((await post(page, `/api/channels/${ch2}/google`, { clientId: "client-2", clientSecret: "client-2-secret-value" }, "PUT")).status, 400);
    await page.goto(`${APP}/youtube`); await page.getByText("Using shared keys").waitFor(); await page.getByLabel("Client ID").fill("client-2.apps.googleusercontent.com"); await page.getByLabel("Client secret").fill("client-2-secret-value"); await page.getByRole("button", { name: "Save keys" }).click(); await page.getByText("Keys saved").waitFor();
    const c = sql(`select ciphertext from user_secrets where kind='google_client_secret' and ref='${ch2}'`); assert.match(c, /^v1\./); assert.ok(!c.includes("client-2-secret"), "the client secret is stored in the clear"); assert.equal(sql(`select google_client_id from channels where id='${ch2}'`), "client-2.apps.googleusercontent.com");
    // Before any upload of its own, the page shows none of the first channel's uploads, and public publishing stays locked although the first channel has passed its test.
    await page.reload(); await page.getByText("Using this channel's keys").waitFor(); await page.getByText("No uploads yet").waitFor(); await page.getByText("0 of 100 uploads today").waitFor();
    await page.getByRole("button", { name: "Connect YouTube channel" }).click(); await page.getByText("Connected to Tech Toons").waitFor(); await shot("youtube-second-channel");
    assert.equal(sql(`select youtube_channel_id from youtube_accounts where channel_id='${ch2}'`), "UC2"); assert.equal(sql(`select youtube_channel_id from youtube_accounts where channel_id='${ch1}'`), "UC1");
    assert.equal((await post(page, "/api/youtube", { channelId: ch2, publicEnabled: true }, "PATCH")).status, 409);
    const token = sql(`select ciphertext from user_secrets where kind='youtube_refresh_token' and ref='${ch2}'`); google.state.nextChannel = "UC1"; await page.goto(`${APP}/api/youtube/connect?channel=${ch2}`); await page.getByText("already connected to My channel").waitFor();
    assert.equal(sql(`select youtube_channel_id from youtube_accounts where channel_id='${ch2}'`), "UC2"); assert.equal(sql(`select ciphertext from user_secrets where kind='youtube_refresh_token' and ref='${ch2}'`), token);
    const same = await post(page, `/api/channels/${ch2}/google`, { clientId: "client-2.apps.googleusercontent.com", clientSecret: "client-2-secret-value" }, "PUT"); assert.equal(same.status, 200); assert.equal(same.body.message, null); assert.equal(sql(`select status from youtube_accounts where channel_id='${ch2}'`), "connected");
  });
  await step("each channel gets its own daily episode, and one expired login does not stop the others", async () => {
    assert.equal((await post(page, "/api/automation", { channelId: ch2, enabled: true, mode: "automatic", tts_provider: "babble" }, "PATCH")).status, 200); assert.equal(sql(`select count(*) from channels where enabled and mode='automatic'`), "2");
    // The first channel made today's episode in an earlier step; move it to yesterday so today is free again. Then its login expires.
    sql(`update episodes set slot_date = slot_date - 1 where channel_id='${ch1}' and origin='scheduled'; update youtube_accounts set status='reauth_required' where channel_id='${ch1}'`);
    const before = google.state.videos.length, r = await worker(); assert.equal(r.code, 0, r.out); assert.match(r.out, /Rendered 2, published 1/);
    const e2 = sql(`select id from episodes where channel_id='${ch2}' and origin='scheduled'`); assert.match(e2, /^[0-9a-f-]{36}$/); assert.equal(status(e2), "published");
    assert.equal(google.state.videos.length, before + 1); const v = google.state.videos.at(-1); assert.equal(v.client, "client-2.apps.googleusercontent.com"); assert.equal(v.channel, "UC2"); assert.equal(v.status.privacyStatus, "private");
    const e1 = sql(`select id from episodes where channel_id='${ch1}' and origin='scheduled' order by slot_date desc limit 1`); assert.equal(status(e1), "awaiting_approval"); assert.match(sql(`select string_agg(message, ' | ') from generation_logs where episode_id='${e1}' and stage='upload'`), /Reconnect it on the YouTube Publishing page/);
    assert.equal(sql("select count(*) from episodes where origin='scheduled'"), "3"); const again = await worker(); assert.equal(again.code, 0, again.out); assert.match(again.out, /Rendered 0, published 0/); assert.equal(sql("select count(*) from episodes where origin='scheduled'"), "3"); assert.equal(google.state.videos.length, before + 1);
    // The YouTube page lists and counts only the current channel's uploads, and the private test unlocks public publishing for this channel alone.
    const jobs = (ch) => sql(`select count(*) from publishing_jobs j join episodes e on e.id = j.episode_id where e.channel_id='${ch}'`);
    await page.goto(`${APP}/youtube`); await page.getByText("1 of 100 uploads today").waitFor(); assert.equal(await page.locator("main section li").count(), +jobs(ch2)); assert.equal(jobs(ch2), "1");
    assert.equal((await post(page, "/api/youtube", { channelId: ch2, publicEnabled: true }, "PATCH")).status, 200); await post(page, "/api/youtube", { channelId: ch2, publicEnabled: false }, "PATCH");
    assert.equal((await post(page, "/api/channels/current", { id: ch1 })).status, 200);
    // A save from a page still showing the second channel changes that channel, although the cookie now names the first.
    const keep = (ch) => sql(`select retention_days from channels where id='${ch}'`), before1 = keep(ch1); assert.equal((await post(page, "/api/automation", { channelId: ch2, retention_days: before1 === "9" ? 8 : 9 }, "PATCH")).status, 200); assert.equal(keep(ch2), before1 === "9" ? "8" : "9"); assert.equal(keep(ch1), before1);
    await page.goto(`${APP}/youtube`); await page.getByText("Connection expired").waitFor(); assert.notEqual(jobs(ch1), jobs(ch2)); assert.equal(await page.locator("main section li").count(), +jobs(ch1));
    await page.goto(`${APP}/dashboard`); await page.getByText("Reconnect needed").waitFor(); await shot("dashboard-expired-channel");
  });
  await step("a channel's own Gemini key writes its stories, and the other channel keeps the shared key", async () => {
    assert.equal((await post(page, "/api/channels/current", { id: ch2 })).status, 200);
    await page.goto(`${APP}/providers`); await page.getByRole("heading", { name: "This channel's keys" }).waitFor(); assert.equal(await page.getByLabel("Use it for").inputValue(), "channel", "with two channels a new key should default to this channel only");
    await page.getByLabel("API key").fill("e2e-channel-key"); await page.getByRole("button", { name: "Add and test" }).click(); await page.getByText("Provider added and tested").waitFor(); await shot("providers-channel");
    assert.equal(sql(`select channel_id from ai_providers where user_id='${uid}' and channel_id is not null`), ch2); assert.equal(sql(`select count(*) from ai_providers where user_id='${uid}' and channel_id is null`), "1");
    const write = async (ch) => { const from = google.state.storyKeys.length, r = await post(page, "/api/episodes/generate", { channelId: ch, category: "friends", language: "en", durationSec: 40, characters: [], premise: null }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal((await post(page, `/api/episodes/${r.body.id}`, {}, "DELETE")).status, 200); return [...new Set(google.state.storyKeys.slice(from))]; };
    assert.deepEqual(await write(ch2), ["e2e-channel-key"], "the second channel did not use its own key"); assert.deepEqual(await write(ch1), ["e2e-gemini-key"], "the first channel used another channel's key");
    await page.goto(`${APP}/providers`); await page.getByRole("heading", { name: "1. Google Gemini" }).waitFor(); await page.getByRole("heading", { name: "2. Google Gemini" }).waitFor(); // own first, then shared
  });
  await step("an Urdu channel: Kokoro is refused, Gemini speaks Urdu with a Hindi fallback, and the episode renders", async () => {
    const voice = () => sql(`select tts_provider from channels where id='${ch2}'`), urduEpisode = { channelId: ch2, category: "friends", language: "ur", durationSec: 40, characters: [], premise: null };
    assert.equal((await post(page, "/api/automation", { channelId: ch2, language: "en", tts_provider: "kokoro" }, "PATCH")).status, 200);
    const refused = await post(page, "/api/automation", { channelId: ch2, language: "ur", tts_provider: "kokoro" }, "PATCH"); assert.equal(refused.status, 400); assert.match(refused.body.error, /Kokoro cannot speak Urdu/); assert.equal(voice(), "kokoro");
    const early = await post(page, "/api/episodes/generate", urduEpisode); assert.equal(early.status, 400); assert.match(early.body.error, /Kokoro cannot speak Urdu/);
    // Switching a Kokoro channel to Urdu moves it to Gemini.
    assert.equal((await post(page, "/api/automation", { channelId: ch2, language: "ur" }, "PATCH")).status, 200); assert.equal(voice(), "gemini"); assert.equal(sql(`select language from channels where id='${ch2}'`), "ur");
    await page.goto(`${APP}/automation`); await page.getByText("Urdu is spoken by Gemini TTS").waitFor(); assert.equal(await page.getByLabel("Voice provider").locator('option[value="kokoro"]').count(), 0); await shot("automation-urdu");
    await page.goto(`${APP}/audio`); await page.getByLabel("Voice provider").waitFor(); assert.equal(await page.getByLabel("Voice provider").locator('option[value="kokoro"]').count(), 0);
    google.state.refuseUrdu = 1; const from = google.state.tts.length, r = await post(page, "/api/episodes/generate", urduEpisode); assert.equal(r.status, 200, JSON.stringify(r.body)); const id = r.body.id;
    assert.equal(google.state.storyLanguages.at(-1), "ur", "the writer was not asked for Urdu script"); assert.doesNotMatch(sql(`select title from episodes where id='${id}'`), /[\u0600-\u06FF]/, "an Urdu episode's title is not in English");
    const w = await worker(); assert.equal(w.code, 0, w.out); assert.match(w.out, /Rendered 1, published 0/); assert.equal(status(id), "awaiting_approval");
    // One request per speaker (the free tier allows only a few a day); the refused speaker's batch is asked again as Hindi.
    const tts = google.state.tts.slice(from), batch = tts.find((x) => !x.ok), speakers = +sql(`select count(distinct b->>'character') from episode_scenes, jsonb_array_elements(data->'beats') b where episode_id='${id}' and b->>'text' is not null`), lines = +sql(`select count(*) from episode_scenes, jsonb_array_elements(data->'beats') b where episode_id='${id}' and b->>'text' is not null`);
    console.log(`      Gemini voice requests for this episode: ${tts.length} (${speakers} speakers, ${lines} lines, 1 batch refused in Urdu)`);
    assert.ok(batch && batch.lang === "ur" && batch.lines.length > 1, JSON.stringify(tts)); assert.deepEqual(tts.filter((x) => x.lang === "hi").map((x) => x.lines), [batch.lines], "the refused Urdu batch was not retried as Hindi from the same text");
    assert.ok(tts.filter((x) => x.ok).length <= speakers, `${tts.length} voice requests for ${speakers} speakers`); assert.equal(tts.length, speakers + 1);
    assert.deepEqual([...new Set(tts.map((x) => x.key))], ["e2e-channel-key"], "Urdu voices did not use the channel's own Gemini key");
    assert.match(sql(`select string_agg(message, ' | ') from generation_logs where episode_id='${id}' and level='info'`), new RegExp(`spoken in Urdu, ${batch.lines.length} in Hindi`));
    // Every voiced line is kept, so re-rendering spends no Gemini requests at all.
    assert.equal(sql(`select count(*) from audio_assets where episode_id='${id}' and source='generated'`), String(lines)); assert.equal(sql(`select count(*) from audio_assets where episode_id='${id}' and provider='gemini:hi'`), String(batch.lines.length));
    const before = google.state.tts.length; assert.equal((await post(page, `/api/episodes/${id}/action`, { action: "rerender" })).status, 200);
    const again = await worker(); assert.equal(again.code, 0, again.out); assert.match(again.out, /Rendered 1, published 0/); assert.equal(status(id), "awaiting_approval"); assert.equal(google.state.tts.length, before, "a re-render asked Gemini again");
    await page.goto(`${APP}/episodes/${id}`); await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1); await shot("episode-urdu");
    assert.equal((await post(page, `/api/episodes/${id}`, {}, "DELETE")).status, 200);
    // Gemini's daily limit runs out: two Urdu episodes wait for the next run, behind the other channel's episode, which
    // still renders in the same run. Only one Gemini request is spent; the second Urdu episode is put back without one.
    assert.equal(sql(`select tts_provider from channels where id='${ch1}'`), "babble");
    const make = async (body) => { const x = await post(page, "/api/episodes/generate", body); assert.equal(x.status, 200, JSON.stringify(x.body)); return x.body.id; };
    google.state.ttsQuota = 1000; const ua = await make(urduEpisode), ub = await make(urduEpisode), en = await make({ channelId: ch1, category: "friends", language: "en", durationSec: 40, characters: [], premise: null }), q0 = google.state.tts.length;
    const job = (e) => `(select created_at from generation_jobs where episode_id='${e}' and kind='render' order by created_at desc limit 1)`;
    const q = await worker(); assert.equal(q.code, 0, q.out); assert.match(q.out, /Rendered 1, published 0/); assert.match(q.out, /Waiting for the next run/);
    assert.equal(status(en), "awaiting_approval"); assert.equal(status(ua), "ready_to_render"); assert.equal(status(ub), "ready_to_render"); assert.equal(google.state.tts.length - q0, 1, "a skipped Urdu episode asked Gemini again");
    assert.equal(sql(`select ${job(ua)} > ${job(en)} and ${job(ub)} > ${job(en)}`), "t", "a quota wait did not move the job to the back of the queue");
    // After more than three days of waiting, the episode fails for good with the fix in its message.
    sql(`update generation_logs set created_at = created_at - interval '4 days' where episode_id in ('${ua}','${ub}')`);
    const gave = await worker(); assert.equal(gave.code, 0, gave.out); assert.match(gave.out, /Rendered 0, published 0/);
    for (const e of [ua, ub]) { assert.equal(status(e), "failed"); assert.match(sql(`select error from episodes where id='${e}'`), /kept running out; add a key with more quota or switch the voice/); }
    google.state.ttsQuota = 0; for (const e of [ua, ub, en]) assert.equal((await post(page, `/api/episodes/${e}`, {}, "DELETE")).status, 200);
    assert.equal((await post(page, "/api/automation", { channelId: ch2, language: "en", tts_provider: "babble" }, "PATCH")).status, 200);
  });
  await step("a tech channel makes a narrated explainer with no characters", async () => {
    // The suite asks for more episodes in ten minutes than the generate route's limit (10) lets one user, so start this part with a fresh count.
    sql(`delete from rate_limits where key = '${uid}:POST:/api/episodes/generate'`);
    const made = await post(page, "/api/channels", { name: "Tech Explained", kind: "tech" }); assert.equal(made.status, 200, JSON.stringify(made.body)); const ch4 = made.body.id;
    await page.goto(`${APP}/providers`); await page.getByRole("heading", { name: "This channel's keys" }).waitFor(); await page.getByLabel("API key").fill("e2e-tech-key"); await page.getByRole("button", { name: "Add and test" }).click(); await page.getByText("Provider added and tested").waitFor();
    assert.equal(sql(`select count(*) from ai_providers where channel_id='${ch4}'`), "1");
    assert.equal((await post(page, "/api/automation", { channelId: ch4, language: "ur", tts_provider: "gemini" }, "PATCH")).status, 200);
    // A tech channel takes tech topics and a comedy channel comedy categories; "mix" fits both.
    assert.equal((await post(page, "/api/automation", { channelId: ch4, category: "office" }, "PATCH")).status, 400); assert.equal((await post(page, "/api/automation", { channelId: ch1, category: "online_safety" }, "PATCH")).status, 400);
    await page.goto(`${APP}/automation`); await page.getByLabel("Topic").selectOption("online_safety"); assert.equal(await page.getByLabel("Comedy category").count(), 0); assert.equal(await page.locator("main button[aria-pressed]").count(), 0, "a tech channel shows a character picker");
    await page.getByRole("button", { name: "Save settings" }).click(); await page.getByText("Settings saved").waitFor(); await shot("automation-tech"); assert.equal(sql(`select category from channels where id='${ch4}'`), "online_safety");
    await page.goto(`${APP}/generate`); assert.equal(await page.getByLabel("Topic").inputValue(), "online_safety"); assert.equal(await page.getByLabel("Language").inputValue(), "ur"); assert.equal(await page.locator("main button[aria-pressed]").count(), 0, "the generate page shows a cast picker"); assert.equal(await page.getByLabel("Comedy category").count(), 0); await shot("generate-tech");
    const from = google.state.tts.length; await page.getByRole("button", { name: "Generate episode" }).click(); await page.waitForURL(/\/episodes\/[0-9a-f-]{36}/); const id = page.url().split("/").pop();
    assert.equal(google.state.storyKeys.at(-1), "e2e-tech-key", "the tech channel's story did not use its own key"); assert.equal(google.state.storyLanguages.at(-1), "ur");
    await poll(() => status(id), "awaiting_approval");
    const story = JSON.parse(sql(`select story from episodes where id='${id}'`)); assert.deepEqual(story.characters, ["narrator"]); assert.equal(story.category, "online_safety");
    assert.ok(+sql(`select count(*) from episode_scenes where episode_id='${id}'`) >= 3); assert.equal(sql(`select count(*) from episode_scenes where episode_id='${id}' and data->'graphic' is null`), "0", "a tech scene has no graphic");
    assert.equal(sql(`select count(*) from episode_scenes, jsonb_array_elements(data->'beats') b where episode_id='${id}' and b->>'character' <> 'narrator'`), "0");
    assert.doesNotMatch(sql(`select title from episodes where id='${id}'`), /[\u0600-\u06FF]/, "a tech episode's title is not in English");
    const tts = google.state.tts.slice(from), lines = +sql(`select count(*) from episode_scenes, jsonb_array_elements(data->'beats') b where episode_id='${id}' and b->>'text' is not null`);
    console.log(`      Gemini voice requests for the tech episode: ${tts.length} (1 narrator, ${lines} lines)`);
    assert.ok(tts.length >= 1 && tts.length <= 3, JSON.stringify(tts.map((x) => [x.lang, x.lines.length]))); assert.ok(tts.every((x) => x.lang === "ur" || x.lang === "hi"), "a narration line was not voiced in Urdu or Hindi"); assert.deepEqual([...new Set(tts.map((x) => x.key))], ["e2e-tech-key"], "the narration did not use the channel's own Gemini key");
    await page.reload(); await page.getByText("Online safety", { exact: true }).waitFor(); await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1); await shot("tech-episode");
    assert.equal((await post(page, `/api/episodes/${id}`, {}, "DELETE")).status, 200); assert.equal((await post(page, "/api/channels/current", { id: ch1 })).status, 200);
  });
  await step("every kind can be chosen; a city channel makes no daily video and logs no error", async () => {
    const made = await post(page, "/api/channels", { name: "City later", kind: "city" }); assert.equal(made.status, 200, JSON.stringify(made.body)); const ch3 = made.body.id; assert.equal(sql(`select kind from channels where id='${ch3}'`), "city");
    assert.equal((await post(page, "/api/automation", { channelId: ch3, enabled: true, category: "office" }, "PATCH")).status, 200);
    await page.goto(`${APP}/automation`); await page.getByText("Daily videos start when this format is ready").waitFor(); await shot("automation-not-built");
    await page.goto(`${APP}/generate`); await page.getByText("Daily videos start when this format is ready").waitFor(); assert.equal(await page.getByRole("button", { name: "Generate episode" }).count(), 0);
    assert.equal((await post(page, "/api/episodes/generate", { channelId: ch3, category: "friends", language: "en", durationSec: 40, characters: [], premise: null })).status, 409);
    const errors = () => sql("select count(*) from generation_logs where level='error'"), before = errors(), r = await (await fetch(`${APP}/api/cron/daily`, { headers: { authorization: "Bearer cron-secret-cron-secret" } })).json();
    assert.equal(r.created, 0, JSON.stringify(r)); assert.ok(r.results.includes("City later: Daily videos start when this format is ready"), JSON.stringify(r.results)); assert.equal(errors(), before);
    assert.equal(sql(`select count(*) from episodes where channel_id='${ch3}'`), "0"); assert.equal(sql(`select last_run_result from channels where id='${ch3}'`), "City later: Daily videos start when this format is ready");
    await page.goto(`${APP}/automation`); await page.getByLabel("Kind").selectOption("trending"); await page.getByRole("button", { name: "Change kind" }).click(); await poll(() => sql(`select kind from channels where id='${ch3}'`), "trending", 20_000); // the "Kind changed" notice can vanish when the page refreshes
    assert.equal((await post(page, `/api/channels/${ch3}`, { kind: "radio" }, "PATCH")).status, 400); assert.equal((await post(page, `/api/channels/${ch3}`, { kind: "tech" }, "PATCH")).status, 200); assert.equal(sql(`select kind from channels where id='${ch3}'`), "tech");
    // Now built, the same channel shows the tech form; the comedy category it still holds ("office") starts as "Surprise me".
    await page.goto(`${APP}/automation`); assert.equal(await page.getByLabel("Topic").inputValue(), "mix"); await page.goto(`${APP}/generate`); assert.equal(await page.getByLabel("Topic").inputValue(), "mix");
    // An open episode would still be written, rendered and published as comedy, so the kind cannot change until it is finished or deleted.
    const open = await post(page, "/api/episodes/generate", { channelId: ch2, category: "friends", language: "en", durationSec: 40, characters: [], premise: null }); assert.equal(open.status, 200, JSON.stringify(open.body));
    const refused = await post(page, `/api/channels/${ch2}`, { kind: "tech" }, "PATCH"); assert.equal(refused.status, 409); assert.match(refused.body.error, /Finish or delete this channel's open episodes first/); assert.equal(sql(`select kind from channels where id='${ch2}'`), "comedy");
    assert.equal((await post(page, `/api/episodes/${open.body.id}`, {}, "DELETE")).status, 200);
    assert.equal((await post(page, `/api/channels/${ch2}`, { kind: "tech" }, "PATCH")).status, 200); assert.equal((await post(page, `/api/channels/${ch2}`, { kind: "comedy" }, "PATCH")).status, 200);
    assert.equal((await post(page, "/api/channels/current", { id: ch1 })).status, 200);
  });
  await step("the channel cookie cannot open another user's channel", async () => {
    const c2 = await browser.newContext(), p2 = await c2.newPage(); await p2.goto(`${APP}/login`); assert.equal((await post(p2, "/api/auth/signin", { mode: "signin", email: "second@example.com", password: PASS })).status, 200);
    const own = sql("select c.id from channels c join auth.users u on u.id = c.user_id where u.email='second@example.com'"); assert.equal((await post(p2, `/api/channels/${own}`, { name: "Second studio" }, "PATCH")).status, 200);
    await c2.addCookies([{ name: "channel", value: ch1, url: APP }]); await p2.goto(`${APP}/dashboard`); await p2.locator("h1").waitFor(); assert.equal(await p2.locator("select").first().inputValue(), own); await p2.getByText("Second studio").first().waitFor();
    const body = await p2.locator("body").innerText(); for (const other of ["Test Toons", "Tech test", "Tech Toons"]) assert.ok(!body.includes(other), `the second account sees ${other}`);
    for (const [u, b, m] of [["/api/channels/current", { id: ch1 }, "POST"], [`/api/channels/${ch1}`, { name: "Taken" }, "PATCH"], [`/api/channels/${ch1}/google`, { clientId: "x.apps.googleusercontent.com", clientSecret: "xxxxxxxxxxxx" }, "PUT"], [`/api/channels/${ch1}`, {}, "DELETE"], ["/api/automation", { channelId: ch1, retention_days: 5 }, "PATCH"], ["/api/youtube", { channelId: ch1, publicEnabled: false }, "PATCH"], ["/api/youtube", { channelId: ch1 }, "POST"], [`/api/youtube?channelId=${ch1}`, {}, "DELETE"], ["/api/episodes/generate", { channelId: ch1, category: "friends", language: "en", durationSec: 40, characters: [], premise: null }, "POST"], ["/api/providers", { kind: "gemini", apiKey: "e2e-gemini-key", channelId: ch1 }, "POST"], ["/api/tts", { text: "Hello", voice: "Puck", language: "en", channelId: ch1 }, "POST"]]) assert.equal((await post(p2, u, b, m)).status, 404, `${m} ${u}`);
    assert.equal(sql("select count(*) from ai_providers p join auth.users u on u.id = p.user_id where u.email='second@example.com'"), "0");
    assert.equal((await p2.goto(`${APP}/api/youtube/connect?channel=${ch1}`)).status(), 404); assert.equal(sql(`select name from channels where id='${ch1}'`), "My channel"); await c2.close();
  });
  await step("studio pages work, on phones too", async () => { await page.goto(`${APP}/studio?episode=${first}`); await page.getByRole("button", { name: "Add voices and music" }).click(); await page.getByRole("button", { name: "Refresh voices" }).waitFor({ timeout: 60_000 }); await page.getByRole("button", { name: "Play" }).click(); await page.waitForTimeout(1500); await page.getByRole("button", { name: "Pause" }).click(); await shot("studio"); for (const p of ["audio", "episodes", "settings"]) { await page.goto(`${APP}/${p}`); await page.locator("h1").waitFor(); await page.waitForTimeout(600); await shot(p); } await page.setViewportSize({ width: 390, height: 844 }); for (const p of ["dashboard", "studio", "automation", `episodes/${first}`]) { await page.goto(`${APP}/${p}`); await page.locator("h1").waitFor(); await page.waitForTimeout(500); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${p} scrolls sideways`); await shot(`mobile-${p.split("/")[0]}`); } });
  // Slow and needs the internet (about 100 MB of voice model and ffmpeg), so it is opt-in: npm run test:e2e -- --full
  if (process.argv.includes("--full")) {
    await page.setViewportSize({ width: 1360, height: 900 });
    await step("Kokoro voices work inside the app's security policy", async () => { await page.goto(`${APP}/audio`); await page.getByLabel("Voice provider").selectOption("kokoro"); const b = page.getByRole("button", { name: "Test provider" }); const heard = page.evaluate(() => new Promise((r) => { const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { r(this.buffer.duration); return start.apply(this, a); }; })); await b.click(); const sec = await Promise.race([heard, new Promise((r) => setTimeout(() => r(0), 1_500_000))]); await shot("kokoro"); assert.ok(sec > 1, `No speech was played: ${await page.locator("main").innerText()}`); });
    await step("the ffmpeg fallback renders inside the app when the browser has no H.264 encoder", async () => {
      assert.equal((await post(page, "/api/episodes/generate", { channelId: ch1, category: "friends", language: "en", durationSec: 40, characters: ["sana", "ammi"], premise: null })).status, 200); const id = sql("select id from episodes order by created_at desc limit 1");
      const p = await ctx.newPage(); await p.addInitScript(() => { const real = VideoEncoder.isConfigSupported.bind(VideoEncoder); VideoEncoder.isConfigSupported = async (c) => (c.codec.startsWith("avc") ? { supported: false, config: c } : real(c)); }); p.on("pageerror", (e) => problems.push(e.message)); p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
      await p.goto(`${APP}/settings`); await p.getByText("Can render slowly").waitFor(); await p.goto(`${APP}/episodes/${id}`); await p.getByRole("button", { name: /^Render/ }).first().click(); await poll(() => status(id), "awaiting_approval", 280_000); await p.close();
    });
  }
  await step("before the channels upgrade is run, the app says which file to run", async () => {
    const reload = () => sql("notify pgrst, 'reload schema'"); sql("alter table channels rename to channels_before_upgrade"); reload();
    try { for (let i = 0; ; i++) { await page.goto(`${APP}/settings`); if (page.url().endsWith("/setup")) break; if (i > 30) throw new Error(`Expected the setup page, got ${page.url()}`); await page.waitForTimeout(500); } await page.getByText("Run supabase/migrations/20261229000000_channels.sql in the Supabase SQL editor").waitFor(); await shot("setup-upgrade"); }
    finally { sql("alter table channels_before_upgrade rename to channels"); reload(); }
    for (let i = 0; ; i++) { await page.goto(`${APP}/settings`); if (!page.url().endsWith("/setup")) break; if (i > 30) throw new Error("The app still asks for the upgrade"); await page.waitForTimeout(500); } await page.getByRole("heading", { name: "Application settings" }).waitFor();
    // The same for the per-channel AI keys upgrade.
    sql("alter table ai_providers rename column channel_id to channel_id_before_upgrade"); reload();
    try { for (let i = 0; ; i++) { await page.goto(`${APP}/settings`); if (page.url().endsWith("/setup")) break; if (i > 30) throw new Error(`Expected the setup page, got ${page.url()}`); await page.waitForTimeout(500); } await page.getByText("supabase/migrations/20261230000000_channel_ai_keys.sql in the Supabase SQL editor").waitFor(); await shot("setup-upgrade-ai-keys"); }
    finally { sql("alter table ai_providers rename column channel_id_before_upgrade to channel_id"); reload(); }
    for (let i = 0; ; i++) { await page.goto(`${APP}/settings`); if (!page.url().endsWith("/setup")) break; if (i > 30) throw new Error("The app still asks for the AI keys upgrade"); await page.waitForTimeout(500); } await page.getByRole("heading", { name: "Application settings" }).waitFor();
  });
  await step("no browser errors along the way", async () => assert.deepEqual(problems, []));
  failed = false; console.log("\nAll end-to-end checks passed"); if (log) console.log("Server stderr:", log.slice(0, 1500));
} catch (e) { console.error("\nFAILED:", e.message); console.error("Server stderr:", log.slice(-2500)); try { console.error("Logs:", sql("select stage, level, message from generation_logs order by created_at desc limit 8")); await browser?.contexts()[0]?.pages()[0]?.screenshot({ path: `${shots}/failure.png` }); } catch {} } finally { await browser?.close(); for (const c of cleanup.reverse()) await c(); }
process.exit(failed ? 1 : 0);
