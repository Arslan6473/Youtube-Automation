import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRESET_CHARACTERS as CAST } from "@/core/characters";
import { mockStory } from "@/core/mock-stories";
import { request } from "./helpers";
import { speechWithGaps } from "./speech";

// A stand-in for our /api/tts route: one line becomes speech; several lines come back read with pauses, as Gemini is asked to.
type Body = { language: string; text?: string; lines?: string[] };
const calls: Body[] = [];
let refuseUrdu = false, gap = 1.5, quota: { retryAfter?: number }[] = [];
const audio = (texts: string[]) => new Response(speechWithGaps(texts, gap).buffer as ArrayBuffer);
vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(async (_url: string, body: Body) => {
    calls.push(body);
    const q = quota.shift(); if (q) return new Response(JSON.stringify({ error: "quota", reason: "quota", ...(q.retryAfter !== undefined ? { retryAfter: String(q.retryAfter) } : {}) }), { status: 429 });
    if (refuseUrdu && body.language === "ur") return new Response(JSON.stringify({ error: "no audio", reason: "no_audio" }), { status: 502 });
    return audio(body.lines ?? [body.text!]);
  }),
}));
vi.mock("@/engine/audio/pcm", async (orig) => ({ ...(await orig<typeof import("@/engine/audio/pcm")>()), decodeAudio: vi.fn(async (b: ArrayBuffer) => ({ samples: new Float32Array(b), sampleRate: 24000 })) }));

const { prepareVoices } = await import("@/engine/pipeline");
const { geminiPacing, geminiProvider, QUOTA_USED_UP } = await import("@/engine/audio/tts/gemini");
const sleeps: number[] = [];
geminiPacing.ms = 0; geminiPacing.sleep = async (ms) => { sleeps.push(ms); };
beforeEach(() => { calls.length = 0; sleeps.length = 0; refuseUrdu = false; gap = 1.5; quota = []; });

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
  it("voices one speaker line by line when the batch cannot be cut with confidence", async () => {
    gap = 0.2; const s = story(6), lines = lineIds(s).length;
    await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "c3" });
    expect(calls.filter((c) => c.lines)).toHaveLength(speakers(s)); expect(calls.filter((c) => c.text)).toHaveLength(lines);
  });
  it("never voices a line that already has a saved take", async () => {
    const s = story(7); globalThis.fetch = vi.fn(async () => audio(["سلام"])) as typeof fetch;
    await prepareVoices({ story: s, cast: CAST, provider: "gemini", channelId: "c4", saved: Object.fromEntries(lineIds(s).map((id) => [id, `https://x.test/${id}.wav`])) });
    expect(calls).toHaveLength(0);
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
  it("does not wait for a daily limit that resets hours later", async () => {
    quota = [{ retryAfter: 40_000 }];
    await expect(geminiProvider.synthesize({ ...req, text: "تیسری بات۔", session: new Map() })).rejects.toMatchObject({ reason: "quota" }); expect(calls).toHaveLength(1);
  });
  it("spaces requests to stay under three a minute", async () => {
    geminiPacing.ms = 21_000;
    try { await geminiProvider.synthesize({ ...req, text: "ایک۔", session: new Map() }); await geminiProvider.synthesize({ ...req, text: "دو۔", session: new Map() }); } finally { geminiPacing.ms = 0; }
    expect(sleeps.some((ms) => ms > 20_000)).toBe(true);
  });
});
