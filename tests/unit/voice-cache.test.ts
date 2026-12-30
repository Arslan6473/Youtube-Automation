import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRESET_CHARACTERS as CAST } from "@/core/characters";
import { mockStory } from "@/core/mock-stories";
import { request } from "./helpers";
import { speechWithGaps } from "./speech";

// A stand-in for our /api/tts route: one line becomes speech; several lines come back read with pauses, as Gemini is asked to.
type Body = { language: string; text?: string; lines?: string[] };
const calls: Body[] = [];
let refuseUrdu = false, gap = 1.5, quota: { retryAfter?: number; detail?: string }[] = [], down = 0, stretch = 1, inner = 0;
const audio = (texts: string[]) => new Response(speechWithGaps(texts, gap, 24000 * stretch).buffer as ArrayBuffer);
vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(async (_url: string, body: Body) => {
    calls.push(body);
    const q = quota.shift(); if (q) return new Response(JSON.stringify({ error: "quota", reason: "quota", ...(q.retryAfter !== undefined ? { retryAfter: String(q.retryAfter) } : {}), ...(q.detail ? { detail: q.detail } : {}) }), { status: 429 });
    if (body.lines && down > 0) { down--; return new Response(JSON.stringify({ error: "Gemini did not answer in time", reason: "unavailable" }), { status: 503 }); }
    if (refuseUrdu && body.language === "ur") return new Response(JSON.stringify({ error: "no audio", reason: "no_audio" }), { status: 502 });
    if (body.lines && inner) { const [a, ...rest] = body.lines, w = a!.split(" "), h = Math.ceil(w.length / 2); return new Response(speechWithGaps([w.slice(0, h).join(" "), w.slice(h).join(" "), ...rest], [inner, ...rest.map(() => gap)]).buffer as ArrayBuffer); }
    return audio(body.lines ?? [body.text!]);
  }),
}));
vi.mock("@/engine/audio/pcm", async (orig) => ({ ...(await orig<typeof import("@/engine/audio/pcm")>()), decodeAudio: vi.fn(async (b: ArrayBuffer) => ({ samples: new Float32Array(b), sampleRate: 24000 })) }));

const { prepareVoices } = await import("@/engine/pipeline");
const { batchesOf, BATCH, geminiPacing, geminiProvider, QUOTA_USED_UP } = await import("@/engine/audio/tts/gemini");
const { durationOf } = await import("@/engine/audio/pcm");
const { estimateSpeechSec } = await import("@/core/story");
const sleeps: number[] = [], STRETCH = 1.3; // speech this slow makes the episode too long at normal speed, and fits once re-timed
geminiPacing.ms = 0; geminiPacing.sleep = async (ms) => { sleeps.push(ms); };
beforeEach(() => { calls.length = 0; sleeps.length = 0; refuseUrdu = false; gap = 1.5; quota = []; down = 0; stretch = 1; inner = 0; });

const story = (seed = 3) => mockStory(request({ language: "ur", seed }));
const speakers = (s: ReturnType<typeof story>) => new Set(s.scenes.flatMap((x) => x.beats).filter((b) => b.text).map((b) => b.character)).size;
const lineIds = (s: ReturnType<typeof story>) => s.scenes.flatMap((sc, si) => sc.beats.flatMap((b, bi) => (b.text ? [`s${si}b${bi}`] : [])));

describe("Gemini voices per episode", () => {
  it("asks once per speaker, and re-timing costs nothing", async () => {
    const s = story(), { timeline } = await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "c1" });
    expect(timeline.dialogue).toHaveLength(lineIds(s).length); expect(calls.length).toBeLessThanOrEqual(speakers(s)); expect(calls.every((c) => c.lines)).toBe(true);
  });
  it("keeps every voiced line as a saved take", async () => {
    const s = story(4), kept: string[] = [];
    await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "c1b", onTake: async (id) => { kept.push(id); } });
    expect(kept.sort()).toEqual(lineIds(s).sort());
  });
  it("reads a refused speaker's whole batch as Hindi, and a retry asks for Hindi straight away", async () => {
    refuseUrdu = true; const s = story(5), r = await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "c2" });
    expect(calls.map((c) => c.language)).toEqual(Array.from({ length: speakers(s) }, () => ["ur", "hi"]).flat()); expect(Object.values(r.voices).every((v) => v.language === "hi")).toBe(true);
    calls.length = 0; await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "c2" });
    expect(calls.map((c) => c.language)).toEqual(Array.from({ length: speakers(s) }, () => "hi"));
  });
  it("cuts a batch without clear pauses at its quietest points instead of voicing every line again, and keeps none of it", async () => {
    gap = 0.2; const s = story(6), kept: string[] = [];
    const { voices } = await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "c3", onTake: async (id) => { kept.push(id); } });
    expect(calls.filter((c) => c.lines)).toHaveLength(speakers(s)); expect(calls.filter((c) => c.text)).toHaveLength(0);
    expect(Object.keys(voices)).toHaveLength(lineIds(s).length); expect(kept).toEqual([]);
  });
  it("never voices a line that already has a saved take", async () => {
    const s = story(7); globalThis.fetch = vi.fn(async () => audio(["سلام"])) as typeof fetch;
    await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "c4", saved: Object.fromEntries(lineIds(s).map((id) => [id, `https://x.test/${id}.wav`])) });
    expect(calls).toHaveLength(0);
  });
});

describe("batch size and failures", () => {
  const many = Array.from({ length: 14 }, (_, i) => `یہ جملہ نمبر ${i + 1} ہے اور یہ تھوڑا سا لمبا ہے تاکہ وقت لگے۔`);
  it("splits a speaker's lines into batches of at most six lines and about 25 seconds, in order", () => {
    const b = batchesOf(many);
    expect(b.flat()).toEqual(many); expect(b.length).toBeGreaterThan(2);
    for (const x of b) { expect(x.length).toBeLessThanOrEqual(BATCH.lines); if (x.length > 1) expect(x.reduce((a, t) => a + estimateSpeechSec(t), 0)).toBeLessThanOrEqual(BATCH.seconds); }
  });
  it("sends one request per batch", async () => {
    const session = new Map<string, unknown>(); await geminiProvider.prefetch!({ texts: many, voice: CAST[0]!.voice, language: "ur", channelId: "b1", session });
    expect(calls).toHaveLength(batchesOf(many).length); expect(session.size).toBe(many.length);
  });
  it("voices the lines one by one when a batch fails for a reason other than quota or the key", async () => {
    down = 100; const s = story(8), r = await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "b2" });
    expect(Object.keys(r.voices).sort()).toEqual(lineIds(s).sort()); expect(calls.filter((c) => c.text)).toHaveLength(lineIds(s).length);
  });
  it("still stops on quota during a batch", async () => {
    quota = [{ retryAfter: 40_000 }];
    await expect(prepareVoices({ story: story(9), cast: CAST, provider: "gemini", channelId: "b3" })).rejects.toMatchObject({ reason: "quota" }); expect(calls).toHaveLength(1);
  });
});

describe("saved takes and re-timing", () => {
  const asFetch = (pcms: Record<string, Float32Array>) => vi.fn(async (url: string) => new Response(pcms[url.split("/").pop()!.replace(".wav", "")]!.buffer as ArrayBuffer)) as unknown as typeof fetch;
  it("a second render of an episode that needed re-timing re-times the app's own takes and makes no requests", async () => {
    stretch = STRETCH; const s = story(10), kept: Record<string, Float32Array> = {};
    const first = await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "r1", onTake: async (id, pcm) => { kept[id] = pcm.samples; } });
    expect(first.timeline.fit).toBe("ok"); expect(Object.keys(kept).sort()).toEqual(lineIds(s).sort());
    calls.length = 0; globalThis.fetch = asFetch(kept);
    const saved = Object.fromEntries(lineIds(s).map((id) => [id, `https://x.test/${id}.wav`]));
    const second = await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "r1", saved });
    expect(calls).toHaveLength(0); expect(second.timeline.fit).toBe("ok");
    // The owner's own recordings keep their timing.
    const rec = lineIds(s)[0]!, third = await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "r1", saved, recorded: [rec] });
    expect(durationOf(third.voices[rec]!.pcm)).toBeCloseTo(kept[rec]!.length / 24000, 3); expect(durationOf(third.voices[lineIds(s)[1]!]!.pcm)).not.toBeCloseTo(kept[lineIds(s)[1]!]!.length / 24000, 3);
  });
  it("uses but does not keep lines cut from a batch with a small margin", async () => {
    // Every batch is read with a 0.55 s pause inside its first line, against 0.9 s between lines: the cut is right, but not sure.
    gap = 0.9; inner = 0.55; const s = story(11), kept: string[] = [];
    const r = await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "r2", onTake: async (id) => { kept.push(id); } });
    expect(Object.keys(r.voices)).toHaveLength(lineIds(s).length); expect(calls.every((c) => c.lines)).toBe(true); expect(kept).toEqual([]);
  });
});

describe("Gemini free-tier limits", () => {
  const req = { text: "سلام بھائی۔", voice: CAST[0]!.voice, language: "ur" as const, tempo: 1, channelId: "q" };
  it("waits as long as Gemini asks after a quota reply, then tries once more", async () => {
    quota = [{ retryAfter: 30 }]; await geminiProvider.synthesize({ ...req, session: new Map() });
    expect(calls).toHaveLength(2); expect(sleeps).toContain(30_000);
  });
  it("stops as retryable when the quota is still used up, without trying Hindi", async () => {
    quota = [{ retryAfter: 5 }, { retryAfter: 5 }];
    await expect(geminiProvider.synthesize({ ...req, text: "دوسری بات۔", session: new Map() })).rejects.toMatchObject({ message: QUOTA_USED_UP, reason: "quota" });
    expect(calls.map((c) => c.language)).toEqual(["ur", "ur"]);
  });
  it("does not wait for a daily limit that resets hours later, and says what Google said", async () => {
    quota = [{ retryAfter: 40_000, detail: "Quota exceeded for metric: generate_requests_per_model_per_day, limit: 10" }];
    await expect(geminiProvider.synthesize({ ...req, text: "تیسری بات۔", session: new Map() })).rejects.toMatchObject({ reason: "quota", message: `${QUOTA_USED_UP} Google said: Quota exceeded for metric: generate_requests_per_model_per_day, limit: 10` }); expect(calls).toHaveLength(1);
  });
  it("spaces requests to stay under three a minute", async () => {
    geminiPacing.ms = 21_000;
    try { await geminiProvider.synthesize({ ...req, text: "ایک۔", session: new Map() }); await geminiProvider.synthesize({ ...req, text: "دو۔", session: new Map() }); } finally { geminiPacing.ms = 0; }
    expect(sleeps.some((ms) => ms > 20_000)).toBe(true);
  });
});
