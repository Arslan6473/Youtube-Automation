import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readOrAdopt } from "@/core/channels";
import { bearerMatches, decrypt, encrypt, isValidKey, signState, verifyState } from "@/server/crypto";
import { isTechTopic, TECH_TOPICS } from "@/core/vocab";
import { findRecentUpload, nextQuotaReset, sendChunk, startUpload, uploadStatus, videoBody, CHUNK, type UploadSpec, type YoutubeError, type YtClient } from "@/server/youtube/api";
import { consentUrl, exchangeCode, refreshAccessToken, SCOPES, type GoogleConfig } from "@/server/youtube/oauth";

const KEY = randomBytes(32).toString("base64"), reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => new Response(status === 308 ? null : JSON.stringify(body), { status, headers });
describe("secret storage", () => {
  it("round-trips, never repeats, and hides the value", () => { const a = encrypt("token-ü", "u1:yt:", KEY); expect(decrypt(a, "u1:yt:", KEY)).toBe("token-ü"); expect(encrypt("token-ü", "u1:yt:", KEY)).not.toBe(a); expect(a).not.toContain("token"); });
  it("refuses another user's context, another key, or edited data", () => { const a = encrypt("t", "u1", KEY), p = a.split("."); expect(() => decrypt(a, "u2", KEY)).toThrow(); expect(() => decrypt(a, "u1", randomBytes(32).toString("base64"))).toThrow(); expect(() => decrypt([p[0], p[1], p[2]!.slice(0, 6), p[3]].join("."), "u1", KEY)).toThrow(); expect(() => encrypt("t", "u1", "c2hvcnQ=")).toThrow(/not a valid key/); });
  it("accepts keys made with openssl in base64 or hex, and nothing else", () => { const raw = randomBytes(32); expect(isValidKey(raw.toString("base64"))).toBe(true); expect(isValidKey(raw.toString("hex"))).toBe(true); expect(isValidKey(` ${raw.toString("hex")}\n`)).toBe(true); for (const bad of [undefined, "", "my secret password", randomBytes(16).toString("base64")]) expect(isValidKey(bad)).toBe(false); const hex = raw.toString("hex"); expect(decrypt(encrypt("x", "c", hex), "c", raw.toString("base64"))).toBe("x"); });
  it("only accepts the exact bearer secret, and never an unset one", () => { const s = "a-long-enough-secret"; expect(bearerMatches(`Bearer ${s}`, s)).toBe(true); for (const h of [null, "", s, `Bearer ${s}x`, "Bearer undefined"]) expect(bearerMatches(h, s)).toBe(false); expect(bearerMatches("Bearer undefined", undefined)).toBe(false); expect(bearerMatches("Bearer ", "")).toBe(false); });
  it("oauth state carries the channel and rejects tampering", () => { const s = signState("u1", "ch1", "n1", KEY, 0); expect(verifyState(s, "u1", "n1", KEY, 1000)).toBe("ch1"); expect(verifyState(s, "u2", "n1", KEY, 1000)).toBeNull(); expect(verifyState(s, "u1", "n2", KEY, 1000)).toBeNull(); expect(verifyState(s, "u1", "n1", KEY, 601_000)).toBeNull(); expect(verifyState("a.b", "u1", "n1", KEY)).toBeNull(); const [b, m] = s.split("."), forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(b!, "base64url").toString()), c: "ch2" })).toString("base64url"); expect(verifyState(`${forged}.${m}`, "u1", "n1", KEY, 1000)).toBeNull(); });
});

describe("per-channel secrets", () => {
  it("reads an old refresh token once, then keeps it under the channel", async () => {
    const rows = new Map<string, string>([["", encrypt("old-token", "u1:youtube_refresh_token:", KEY)]]), ctx = (ref: string) => `u1:youtube_refresh_token:${ref}`;
    const store = { get: async (ref: string) => { const c = rows.get(ref); return c === undefined ? null : decrypt(c, ctx(ref), KEY); }, put: async (ref: string, v: string) => void rows.set(ref, encrypt(v, ctx(ref), KEY)), drop: async (ref: string) => void rows.delete(ref) };
    expect(await readOrAdopt(store, "ch1", true)).toBe("old-token");
    expect([...rows.keys()]).toEqual(["ch1"]); expect(decrypt(rows.get("ch1")!, ctx("ch1"), KEY)).toBe("old-token");
    expect(await readOrAdopt(store, "ch1", true)).toBe("old-token");
    expect(await readOrAdopt({ get: async () => null, put: async () => { throw new Error("must not write"); }, drop: async () => { throw new Error("must not drop"); } }, "ch2", true)).toBeNull();
  });
  it("never gives the old token to a channel that did not own it", async () => {
    const rows = new Map<string, string>([["", "legacy"]]), store = { get: async (ref: string) => rows.get(ref) ?? null, put: async (ref: string, v: string) => void rows.set(ref, v), drop: async (ref: string) => void rows.delete(ref) };
    expect(await readOrAdopt(store, "ch2", false)).toBeNull(); expect([...rows.entries()]).toEqual([["", "legacy"]]);
  });
  it("sees a token another request just moved", async () => {
    let reads = 0; const store = { get: async (ref: string) => (ref === "ch1" && reads++ > 0 ? "moved" : null), put: async () => {}, drop: async () => {} };
    expect(await readOrAdopt(store, "ch1", true)).toBe("moved");
  });
  it("never puts the old token over one a reconnect just saved", async () => {
    // The reconnect lands after the first read of the channel's row: the check right before the copy sees it.
    const rows = new Map<string, string>([["", "expired"]]); let reads = 0;
    const store = { get: async (ref: string) => { if (ref === "ch1" && reads++ === 0) { const v = rows.get("ch1") ?? null; rows.set("ch1", "fresh"); return v; } return rows.get(ref) ?? null; }, put: async (ref: string, v: string) => { if (!rows.has(ref)) rows.set(ref, v); }, drop: async (ref: string) => void rows.delete(ref) };
    expect(await readOrAdopt(store, "ch1", true)).toBe("fresh"); expect(rows.get("ch1")).toBe("fresh");
    // The reconnect lands between that check and the copy: the copy does not overwrite it, and the new token is returned.
    const rows2 = new Map<string, string>([["", "expired"]]); let reads2 = 0;
    const store2 = { get: async (ref: string) => { const v = rows2.get(ref) ?? null; if (ref === "ch1" && ++reads2 === 2) rows2.set("ch1", "fresh"); return v; }, put: async (ref: string, v: string) => { if (!rows2.has(ref)) rows2.set(ref, v); }, drop: async (ref: string) => void rows2.delete(ref) };
    expect(await readOrAdopt(store2, "ch1", true)).toBe("fresh"); expect(rows2.get("ch1")).toBe("fresh"); expect(rows2.has("")).toBe(false);
  });
});

describe("Google OAuth", () => {
  const cfg = (r: Response): GoogleConfig => ({ clientId: "id", clientSecret: "shh", redirectUri: "https://a.test/cb", fetcher: async () => r });
  it("asks for offline access and never puts the secret in the URL", () => { const u = new URL(consentUrl(cfg(reply(200)), "st")); expect(u.origin).toBe("https://accounts.google.com"); expect(Object.fromEntries(u.searchParams)).toMatchObject({ access_type: "offline", prompt: "consent", state: "st", scope: SCOPES.join(" ") }); expect(u.href).not.toContain("shh"); });
  it("needs both permissions and a refresh token", async () => { await expect(exchangeCode(cfg(reply(200, { access_token: "a", refresh_token: "r", scope: SCOPES[0] })), "c")).rejects.toThrow(/Both YouTube permissions/); await expect(exchangeCode(cfg(reply(200, { access_token: "a", scope: SCOPES.join(" ") })), "c")).rejects.toThrow(/refresh token/); expect(await exchangeCode(cfg(reply(200, { access_token: "a", refresh_token: "r", scope: SCOPES.join(" ") })), "c")).toEqual({ accessToken: "a", refreshToken: "r" }); });
  it("separates a revoked connection from a temporary fault", async () => { await expect(refreshAccessToken(cfg(reply(400, { error: "invalid_grant" })), "r")).rejects.toMatchObject({ reconnect: true }); await expect(refreshAccessToken(cfg(reply(503)), "r")).rejects.toMatchObject({ reconnect: false }); });
});

describe("YouTube upload protocol", () => {
  const calls: { url: string; init: RequestInit }[] = [], yt = (...r: Response[]): YtClient => ({ accessToken: "at", fetcher: async (url, init) => { calls.push({ url: String(url), init: init! }); return r.shift()!; } });
  const spec = (o: Partial<UploadSpec> = {}): UploadSpec => ({ metadata: { title: "T", description: "D", tags: [], hashtags: ["#Shorts"] }, privacy: "private", publishAt: null, madeForKids: false, language: "en", sizeBytes: 10, ...o });
  it("tells YouTube a cartoon is not realistic synthetic media", () => expect(videoBody({ metadata: { title: "t", description: "d", tags: [], hashtags: [] }, privacy: "private", publishAt: null, madeForKids: false, language: "en", sizeBytes: 1 }).status.containsSyntheticMedia).toBe(false));
  it("files tech topics under Science & Technology and comedy under Comedy", () => { expect(videoBody(spec({ tech: isTechTopic(TECH_TOPICS[0]) })).snippet.categoryId).toBe("28"); expect(videoBody(spec({ tech: isTechTopic("friends") })).snippet.categoryId).toBe("23"); expect(videoBody(spec()).snippet.categoryId).toBe("23"); });
  it("uploads future public videos as private with a release time", () => { const at = "2026-12-20T13:00:00.000Z", now = Date.parse("2026-12-17T00:00:00Z"); expect(videoBody(spec({ privacy: "public", publishAt: at }), now).status).toMatchObject({ privacyStatus: "private", publishAt: at }); expect(videoBody(spec({ privacy: "private", publishAt: at }), now).status).not.toHaveProperty("publishAt"); expect(videoBody(spec({ privacy: "public", publishAt: at }), Date.parse("2026-12-21")).status).toMatchObject({ privacyStatus: "public" }); });
  it("uses a legal chunk size and correct ranges", async () => { expect(CHUNK % 262144).toBe(0); expect(await sendChunk(yt(reply(308, null, { range: "bytes=0-99" })), "https://s", new ArrayBuffer(50), 50, 400)).toEqual({ done: false, next: 100 }); expect((calls.at(-1)!.init.headers as Record<string, string>)["content-range"]).toBe("bytes 50-99/400"); });
  it("resumes from YouTube's own count, or finds it already finished", async () => { expect(await uploadStatus(yt(reply(308)), "https://s", 400)).toEqual({ done: false, next: 0 }); expect(await uploadStatus(yt(reply(200, { id: "v" })), "https://s", 400)).toEqual({ done: true, video: { id: "v" } }); });
  it("classifies failures", async () => { const kind = (r: Response) => uploadStatus(yt(r), "https://s", 1).then(() => "ok", (e: YoutubeError) => e.kind), err = (reason: string) => ({ error: { message: "m", errors: [{ reason }] } }); expect(await kind(reply(404))).toBe("session_lost"); expect(await kind(reply(403, err("quotaExceeded")))).toBe("quota"); expect(await kind(reply(400, err("uploadLimitExceeded")))).toBe("quota"); expect(await kind(reply(401))).toBe("auth"); expect(await kind(reply(503))).toBe("retry"); expect(await kind(reply(403, err("forbidden")))).toBe("fatal"); });
  it("requires an upload address", async () => { await expect(startUpload(yt(reply(200)), spec())).rejects.toMatchObject({ kind: "retry" }); expect(await startUpload(yt(reply(200, {}, { location: "https://s" })), spec())).toBe("https://s"); });
  it("recognises its own earlier upload, not an older video with the same title", async () => { const ch = () => reply(200, { items: [{ contentDetails: { relatedPlaylists: { uploads: "UU" } } }] }), list = (publishedAt: string) => reply(200, { items: [{ snippet: { title: "T", publishedAt }, contentDetails: { videoId: "v9" } }] }); expect(await findRecentUpload(yt(ch(), list("2026-12-17T10:05:00Z")), "T", "2026-12-17T10:00:00Z")).toEqual({ id: "v9" }); expect(await findRecentUpload(yt(ch(), list("2026-12-01T00:00:00Z")), "T", "2026-12-17T10:00:00Z")).toBeNull(); });
  it("waits for midnight Pacific after a quota error", () => expect(nextQuotaReset(new Date("2026-12-17T20:00:00Z")).toISOString()).toBe("2026-12-18T08:05:00.000Z"));
});
