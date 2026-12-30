// Local stand-ins for the outside world. Database, REST layer and auth are the real Supabase components in Docker.
import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { createServer as createVite } from "vite";

export const root = path.resolve(import.meta.dirname, "../..");
const P = { rest: 55492, auth: 55493, api: 55494, google: 55495 }, NET = "127.0.0.1", JWT = "e2e-secret-e2e-secret-e2e-secret-e2e-secret";
const docker = (...a) => execFileSync("docker", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const NET_NAME = "cartoon-e2e";
const NAMES = ["cartoon-e2e-auth", "cartoon-e2e-rest", "cartoon-e2e-pg"];
export const stopContainers = () => { for (const n of NAMES) try { docker("rm", "-f", "-v", n); } catch {} try { docker("network", "rm", NET_NAME); } catch {} };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (role) => { const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role, iss: "e2e", iat: 1700000000, exp: 2000000000 })}`; return `${body}.${createHmac("sha256", JWT).update(body).digest("base64url")}`; };
export const keys = { anon: jwt("anon"), service: jwt("service_role"), url: `http://${NET}:${P.api}`, google: `http://${NET}:${P.google}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 60_000) { const end = Date.now() + ms; for (;;) { try { if (await fn()) return; } catch {} if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`); await sleep(300); } }
export const sql = (q) => execFileSync("docker", ["exec", "-i", NAMES[2], "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qtA"], { input: q, encoding: "utf8" }).trim();

export async function startSupabase() {
  stopContainers(); docker("network", "create", NET_NAME);
  docker("run", "-d", "--name", NAMES[2], "--network", NET_NAME, "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_PASSWORD=pw", "postgres:16-alpine");
  await until("Postgres", () => { docker("exec", NAMES[2], "pg_isready", "-U", "postgres", "-h", "127.0.0.1"); return true; });
  sql(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role authenticator login password 'pw' noinherit; grant anon, authenticated, service_role to authenticator;
       create role supabase_auth_admin login password 'pw' createrole; create schema auth authorization supabase_auth_admin; alter role supabase_auth_admin set search_path = auth; grant create on database postgres to supabase_auth_admin;
       grant usage on schema auth to anon, authenticated, service_role; create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
  docker("run", "-d", "--name", NAMES[0], "--network", NET_NAME, "-p", `${NET}:${P.auth}:9999`, "-e", "GOTRUE_API_HOST=0.0.0.0", "-e", "GOTRUE_API_PORT=9999", "-e", `API_EXTERNAL_URL=${keys.url}/auth/v1`, "-e", "GOTRUE_DB_DRIVER=postgres", "-e", `GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:pw@${NAMES[2]}:5432/postgres?sslmode=disable`,
    "-e", "GOTRUE_SITE_URL=http://localhost:3111", "-e", `GOTRUE_JWT_SECRET=${JWT}`, "-e", "GOTRUE_JWT_AUD=authenticated", "-e", "GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated", "-e", "GOTRUE_JWT_ADMIN_ROLES=service_role", "-e", "GOTRUE_MAILER_AUTOCONFIRM=true", "-e", "GOTRUE_EXTERNAL_EMAIL_ENABLED=true", "supabase/gotrue:v2.200.0");
  await until("Supabase Auth", async () => (await fetch(`http://${NET}:${P.auth}/health`)).ok);
  for (const f of readdirSync(path.join(root, "supabase/migrations")).sort()) sql(readFileSync(path.join(root, "supabase/migrations", f), "utf8"));
  docker("run", "-d", "--name", NAMES[1], "--network", NET_NAME, "-p", `${NET}:${P.rest}:3000`, "-e", `PGRST_DB_URI=postgres://authenticator:pw@${NAMES[2]}:5432/postgres`, "-e", "PGRST_DB_SCHEMAS=public", "-e", "PGRST_DB_ANON_ROLE=anon", "-e", `PGRST_JWT_SECRET=${JWT}`, "postgrest/postgrest:v16.8");
  await until("PostgREST", async () => (await fetch(`http://${NET}:${P.rest}/`)).status < 500);
}

const read = async (req) => { const c = []; for await (const x of req) c.push(x); return Buffer.concat(c); };
const json = (res, code, body, h = {}) => { res.writeHead(code, { "content-type": "application/json", ...h }); res.end(JSON.stringify(body)); };
const listen = (port, fn) => new Promise((r) => { const s = http.createServer((q, a) => fn(q, a).catch((e) => { console.error("[stand-in]", e); a.destroy(); })); s.listen(port, NET, () => r(s)); });

/** Routes like Supabase's gateway, with an in-memory implementation of the signed-URL storage API. */
export async function startGateway() {
  const files = new Map(), tokens = new Map(), sign = (p, use) => { const t = randomBytes(12).toString("hex"); tokens.set(t, `${use}:${p}`); return t; };
  const server = await listen(P.api, async (req, res) => {
    const u = new URL(req.url, keys.url), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    for (const [prefix, port] of [["/rest/v1", P.rest], ["/auth/v1", P.auth]]) if (u.pathname.startsWith(prefix)) {
      const headers = { ...req.headers, host: `${NET}:${port}` }; if (prefix === "/rest/v1" && !headers.authorization) headers.authorization = `Bearer ${headers.apikey}`;
      return void req.pipe(http.request({ host: NET, port, path: u.pathname.slice(prefix.length) + u.search, method: req.method, headers }, (r) => { res.writeHead(r.statusCode, { ...r.headers, ...cors }); r.pipe(res); }));
    }
    const p = decodeURIComponent(u.pathname.replace("/storage/v1", "")), admin = req.headers.authorization === `Bearer ${keys.service}` || req.headers.apikey === keys.service, tok = tokens.get(u.searchParams.get("token")), deny = () => json(res, 400, { error: "Unauthorized", message: "Unauthorized", statusCode: "403" }, cors);
    let m;
    if ((m = /^\/object\/upload\/sign\/(.+)$/.exec(p))) { if (req.method === "POST") return admin ? json(res, 200, { url: `/object/upload/sign/${m[1]}?token=${sign(m[1], "put")}` }) : deny(); if (tok !== `put:${m[1]}`) return deny(); files.set(m[1], { body: await read(req), type: req.headers["content-type"] }); return json(res, 200, { Key: m[1] }, cors); }
    if (req.method === "GET" && (m = /^\/object\/sign\/(.+)$/.exec(p))) {
      const f = files.get(m[1]); if (tok !== `get:${m[1]}` || !f) return deny(); const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? ""), a = r ? +r[1] : 0, b = r && r[2] ? Math.min(+r[2], f.body.length - 1) : f.body.length - 1;
      res.writeHead(r ? 206 : 200, { ...cors, "content-type": f.type, "accept-ranges": "bytes", "content-length": b - a + 1, ...(r ? { "content-range": `bytes ${a}-${b}/${f.body.length}` } : {}) }); return res.end(f.body.subarray(a, b + 1));
    }
    if (!admin) return deny();
    if (req.method === "POST" && (m = /^\/object\/sign\/([^/]+)$/.exec(p))) return json(res, 200, JSON.parse(await read(req)).paths.map((x) => files.has(`${m[1]}/${x}`) ? { path: x, error: null, signedURL: `/object/sign/${m[1]}/${x}?token=${sign(`${m[1]}/${x}`, "get")}` } : { path: x, error: "Either the object does not exist or you do not have access to it", signedURL: null }));
    if (req.method === "POST" && (m = /^\/object\/sign\/(.+)$/.exec(p))) return files.has(m[1]) ? json(res, 200, { signedURL: `/object/sign/${m[1]}?token=${sign(m[1], "get")}` }) : json(res, 400, { error: "not_found", message: "Object not found", statusCode: "404" });
    if (req.method === "DELETE" && (m = /^\/object\/([^/]+)$/.exec(p))) { const gone = JSON.parse(await read(req)).prefixes.filter((x) => files.delete(`${m[1]}/${x}`)); return json(res, 200, gone.map((name) => ({ name }))); }
    json(res, 404, { message: `No route ${req.method} ${p}` }, cors);
  });
  return { files, close: () => server.close() };
}

/** Google OAuth, YouTube Data API with a strict resumable-upload protocol and injected faults, and Gemini chat and text-to-speech endpoints. */
export async function startGoogle() {
  const vite = await createVite({ root, configFile: false, logLevel: "error", server: { middlewareMode: true }, appType: "custom", resolve: { alias: { "@": path.join(root, "src") } }, cacheDir: path.join(root, "node_modules/.vite-e2e") });
  const { mockStory, mockExplainer, MOCK_TEMPLATES, MOCK_URDU_TEMPLATES } = await vite.ssrLoadModule("/src/core/mock-stories.ts"), { PRESET_CHARACTERS } = await vite.ssrLoadModule("/src/core/characters.ts");
  // Each OAuth client has its own secret. Codes and tokens are bound to the client that asked for them, and say which YouTube channel signed in.
  // `nextChannel` makes the next consent sign in as that channel, whatever the client's usual account is.
  const CLIENTS = { e2e: { secret: "e2e-google-secret", channel: "UC1" }, "client-2.apps.googleusercontent.com": { secret: "client-2-secret-value", channel: "UC2" } }, CHANNELS = { UC1: "Test Toons", UC2: "Tech Toons" };
  const s = { videos: [], sessions: new Map(), faults: [], chat: 0, log: [], revoked: false, brokenDrafts: 1, storyKeys: [], storyLanguages: [], explainers: 0, tts: [], refuseUrdu: 0, ttsQuota: 0, urdu: 0, seed: 0, nextChannel: null, access: new Map(), refresh: new Map() };
  const grant = (client, channel) => { const n = client === "e2e" && channel === "UC1" ? null : randomBytes(4).toString("hex"), g = { client, channel, at: n ? `at-${n}` : "at", rt: n ? `rt-${n}-secret` : "rt-super-secret" }; s.access.set(g.at, g); s.refresh.set(g.rt, g); return g; };
  grant("e2e", "UC1");
  const KEYS = ["e2e-gemini-key", "e2e-channel-key", "e2e-tech-key"];
  const server = await listen(P.google, async (req, res) => {
    const u = new URL(req.url, keys.google), body = await read(req); s.log.push(`${req.method} ${u.pathname}`);
    if (u.pathname === "/o/oauth2/v2/auth") { const client = u.searchParams.get("client_id"); if (!CLIENTS[client]) return json(res, 400, { error: "invalid_client" }); const code = `code.${client}.${s.nextChannel ?? CLIENTS[client].channel}`; s.nextChannel = null; res.writeHead(302, { location: `${u.searchParams.get("redirect_uri")}?${new URLSearchParams({ code, state: u.searchParams.get("state") })}` }); return res.end(); }
    if (u.pathname === "/token") {
      const f = new URLSearchParams(body.toString()), client = f.get("client_id"); if (!CLIENTS[client] || f.get("client_secret") !== CLIENTS[client].secret) return json(res, 401, { error: "invalid_client" });
      if (f.get("grant_type") === "authorization_code") { const [, from, channel] = /^code\.(.+)\.(UC\d)$/.exec(f.get("code") ?? "") ?? []; if (from !== client) return json(res, 400, { error: "invalid_grant" }); const g = grant(client, channel); return json(res, 200, { access_token: g.at, refresh_token: g.rt, scope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly" }); }
      const g = s.refresh.get(f.get("refresh_token")); if (s.revoked || !g) return json(res, 400, { error: "invalid_grant" }); if (g.client !== client) return json(res, 400, { error: "unauthorized_client", error_description: "Unauthorized" });
      return json(res, 200, { access_token: g.at });
    }
    if (u.pathname === "/revoke") return json(res, 200, {});
    if (u.pathname === "/v1beta/openai/chat/completions") {
      // The shared key, and keys that only one channel owns. Each story request records which key wrote it.
      const key = (req.headers.authorization ?? "").replace(/^Bearer /, ""); if (!KEYS.includes(key)) return json(res, 400, [{ error: { message: "API key not valid" } }]); s.chat++;
      const msg = JSON.parse(body).messages;
      // A tech explainer request gets the app's own mock explainer (Urdu when the prompt asks for Urdu script) for the requested topic.
      if (msg[0].content.includes("tech explainer")) {
        const ask = msg.find((m) => m.role === "user").content, topic = /topic value "(\w+)"/.exec(ask)[1], urdu = ask.includes('Language value: "ur"') && /Urdu script/.test(ask);
        s.storyKeys.push(key); s.storyLanguages.push(urdu ? "ur" : "en"); s.explainers++;
        const e = mockExplainer({ topic, language: urdu ? "ur" : "en", durationSec: 40, recent: [], seed: 0 });
        if (s.explainers > 1) { const w = () => randomBytes(4).toString("hex"); Object.assign(e, { title: `Fresh Tech ${w()}`, summary: `${w()} ${w()} ${w()} ${w()} ${w()}.` }); }
        return json(res, 200, { choices: [{ message: { content: JSON.stringify(e) } }] });
      }
      if (!msg[0].content.includes("direct 2D cartoon")) return json(res, 200, { choices: [{ message: { content: '{"ok":true}' } }] });
      s.storyKeys.push(key);
      if (s.brokenDrafts-- > 0) return json(res, 200, { choices: [{ message: { content: '{"title":"Half a story"}' } }] });
      const ask = msg.find((m) => m.role === "user").content, cast = PRESET_CHARACTERS.filter((c) => ask.includes(`- ${c.slug} `)), category = /category value "(\w+)"/.exec(ask)[1], n = s.seed++ % MOCK_TEMPLATES.length;
      // An Urdu request (its prompt asks for Urdu script) gets the Urdu story.
      const urdu = ask.includes('Language value: "ur"') && /Urdu script/.test(ask); s.storyLanguages.push(urdu ? "ur" : "en");
      const story = { ...(urdu ? MOCK_URDU_TEMPLATES[0] : MOCK_TEMPLATES[n])([cast[0], cast[1]], {}), category, language: urdu ? "ur" : "en", durationSec: 40, characters: [cast[0].slug, cast[1].slug] }; void mockStory;
      // After every template has been used once, later English stories get a fresh title and summary, so the app's repeat check accepts them.
      // Later Urdu stories get a fresh English title and summary.
      if (urdu && s.urdu++ > 0) { const w = () => randomBytes(4).toString("hex"); Object.assign(story, { title: `Fresh Urdu ${w()} | Urdu Cartoon`, summary: `${w()} ${w()} ${w()} ${w()} ${w()}.` }); }
      if (!urdu && s.seed > MOCK_TEMPLATES.length) { const w = () => randomBytes(4).toString("hex"); Object.assign(story, { title: `Fresh Idea ${w()}`, summary: `${w()} ${w()} ${w()} ${w()} ${w()}.` }); }
      return json(res, 200, { choices: [{ message: { content: "```json\n" + JSON.stringify(story) + "\n```" } }] });
    }
    if (u.pathname === "/v1beta/interactions") {
      // Gemini text to speech. `refuseUrdu` makes that many Urdu requests come back with text and no audio, as a refusal would.
      // Several lines (one paragraph each, after ":\n\n") are read with 1.5 s of silence between them, as the app asks.
      const key = req.headers["x-goog-api-key"], b = JSON.parse(body), ask = b.input[0].content[0].text, lang = /ur-PK/.test(ask) ? "ur" : /hi-IN/.test(ask) ? "hi" : "other";
      const lines = ask.includes(":\n\n") ? ask.slice(ask.indexOf(":\n\n") + 3).split("\n\n") : [ask.slice(ask.indexOf(": ") + 2)];
      if (!KEYS.includes(key)) return json(res, 400, { error: { message: "API key not valid" } });
      // `ttsQuota` makes that many requests come back as the free daily limit used up, resetting hours later.
      if (s.ttsQuota > 0) { s.ttsQuota--; s.tts.push({ key, lang, lines, ok: false, quota: true }); return json(res, 429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "40000s" }] } }); }
      const refused = lang === "ur" && s.refuseUrdu > 0; if (refused) s.refuseUrdu--; s.tts.push({ key, lang, lines, ok: !refused });
      if (refused) return json(res, 200, { outputs: [{ type: "text", text: "I can't produce speech in that language." }] });
      // A voiced buzz about as long as the words would take to say, so the episode lands inside 30 to 60 seconds.
      const rate = 24000, chunks = lines.flatMap((text, i) => {
        const sec = 0.3 + 0.4 * text.split(/\s+/).length, pcm = Buffer.alloc(Math.round(sec * rate) * 2);
        for (let k = 0; k < pcm.length / 2; k++) { const t = k / rate; pcm.writeInt16LE(Math.round(9000 * Math.sin(Math.PI * Math.min(1, t / sec)) * (Math.sin(2 * Math.PI * 160 * t) + 0.5 * Math.sin(2 * Math.PI * 320 * t) * Math.sin(2 * Math.PI * 4 * t))), k * 2); }
        return i < lines.length - 1 ? [pcm, Buffer.alloc(Math.round(1.5 * rate) * 2)] : [pcm];
      });
      return json(res, 200, { outputs: [{ type: "audio", mime_type: `audio/L16;codec=pcm;rate=${rate}`, data: Buffer.concat(chunks).toString("base64") }] });
    }
    const who = s.access.get((req.headers.authorization ?? "").replace(/^Bearer /, "")); if (!who) return json(res, 401, { error: { message: "Invalid Credentials", errors: [{ reason: "authError" }] } });
    if (u.pathname === "/youtube/v3/channels") return json(res, 200, { items: [{ id: who.channel, snippet: { title: CHANNELS[who.channel], thumbnails: {} }, contentDetails: { relatedPlaylists: { uploads: `UU${who.channel.slice(2)}` } } }] });
    if (u.pathname === "/youtube/v3/playlistItems") return json(res, 200, { items: s.videos.filter((v) => v.channel === who.channel).map((v) => ({ snippet: { title: v.snippet.title, publishedAt: v.at }, contentDetails: { videoId: v.id } })) });
    if (u.pathname === "/youtube/v3/videos") return json(res, 200, { items: s.videos.filter((v) => v.channel === who.channel && u.searchParams.get("id").split(",").includes(v.id)).map((v) => ({ id: v.id, status: { ...v.status, uploadStatus: "processed" }, snippet: v.snippet })) });
    if (u.pathname === "/upload/youtube/v3/videos" && req.method === "POST") { const id = randomBytes(6).toString("hex"); s.sessions.set(id, { ...who, meta: JSON.parse(body), total: +req.headers["x-upload-content-length"], got: Buffer.alloc(0), video: null }); res.writeHead(200, { location: `${keys.google}/upload/youtube/v3/videos?upload_id=${id}` }); return res.end(); }
    if (u.pathname === "/upload/youtube/v3/videos" && req.method === "PUT") {
      const x = s.sessions.get(u.searchParams.get("upload_id")); if (!x) return json(res, 404, {}); const range = req.headers["content-range"], more = () => { res.writeHead(308, x.got.length ? { range: `bytes=0-${x.got.length - 1}` } : {}); res.end(); };
      if (range.startsWith("bytes */")) return x.video ? json(res, 200, x.video) : more();
      const fault = s.faults.shift(); if (fault === "503") return json(res, 503, { error: { message: "Backend Error" } });
      const [, a, b, total] = /bytes (\d+)-(\d+)\/(\d+)/.exec(range).map(Number); if (a !== x.got.length || b - a + 1 !== body.length || total !== x.total || (b + 1 !== total && body.length % 262144)) return json(res, 400, { error: { message: `Bad range ${range}` } });
      x.got = Buffer.concat([x.got, body]); if (x.got.length < x.total) return more();
      x.video = { id: `vid${s.videos.length + 1}`, at: new Date().toISOString(), client: x.client, channel: x.channel, ...x.meta, sha: createHash("sha256").update(x.got).digest("hex"), bytes: x.got.length }; s.videos.push(x.video);
      if (fault === "lost-everything") { s.sessions.clear(); return req.socket.destroy(); } if (fault === "lost-reply") return req.socket.destroy(); return json(res, 200, x.video);
    }
    json(res, 404, { error: { message: `No route ${u.pathname}` } });
  });
  return { state: s, load: (file) => vite.ssrLoadModule(file), close: async () => { server.close(); await vite.close(); } };
}
