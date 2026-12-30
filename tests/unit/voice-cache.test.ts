import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRESET_CHARACTERS as CAST } from "@/core/characters";
import { mockStory } from "@/core/mock-stories";
import { request } from "./helpers";

// Gemini's route answers every line with half a second of sound, so the episode is too short and gets re-timed.
const calls: { language: string; text: string }[] = [];
let refuseUrdu = false;
vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(async (_url: string, body: { language: string; text: string }) => {
    calls.push(body);
    if (refuseUrdu && body.language === "ur") return new Response(JSON.stringify({ error: "refused", reason: "refused" }), { status: 422 });
    return new Response(new ArrayBuffer(8));
  }),
}));
vi.mock("@/engine/audio/pcm", async (orig) => ({ ...(await orig<typeof import("@/engine/audio/pcm")>()), decodeAudio: vi.fn(async () => ({ samples: new Float32Array(12000).map((_, i) => Math.sin(i / 9) * 0.5), sampleRate: 24000 })) }));

const { prepareVoices } = await import("@/engine/pipeline");
const { geminiProvider } = await import("@/engine/audio/tts/gemini");
beforeEach(() => { calls.length = 0; refuseUrdu = false; });

describe("Gemini voice cache", () => {
  it("re-timing an episode makes no extra voice requests", async () => {
    const story = mockStory(request({ language: "ur" })), lines = story.scenes.flatMap((s) => s.beats).filter((b) => b.text).length;
    const { timeline } = await prepareVoices({ story, cast: CAST, provider: "gemini", channelId: "c1" });
    expect(timeline.dialogue.length).toBe(lines); expect(calls).toHaveLength(lines); // one request per line, although the episode was re-timed
  });
  it("a line that fell back to Hindi costs two requests once, and only Hindi later", async () => {
    refuseUrdu = true; const session = new Map<string, unknown>(), req = { text: "سلام بھائی۔", voice: CAST[0]!.voice, language: "ur" as const, tempo: 1, channelId: "c2", session };
    expect((await geminiProvider.synthesize(req)).spokenAs).toBe("hi"); expect(calls.map((c) => c.language)).toEqual(["ur", "hi"]);
    await geminiProvider.synthesize({ ...req, tempo: 1.2 }); expect(calls).toHaveLength(2); // same render: repitched locally
    await geminiProvider.synthesize({ ...req, session: new Map() }); expect(calls.map((c) => c.language)).toEqual(["ur", "hi", "hi"]); // a retry asks for Hindi straight away
  });
  it("never voices a line that already has a saved take", async () => {
    const story = mockStory(request({ language: "ur" })), ids = story.scenes.flatMap((s, si) => s.beats.flatMap((b, bi) => (b.text ? [`s${si}b${bi}`] : [])));
    globalThis.fetch = vi.fn(async () => new Response(new ArrayBuffer(8))) as typeof fetch;
    await prepareVoices({ story, cast: CAST, provider: "gemini", channelId: "c3", saved: Object.fromEntries(ids.map((id) => [id, `https://x.test/${id}.wav`])) });
    expect(calls).toHaveLength(0);
  });
});
