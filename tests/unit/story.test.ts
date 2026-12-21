import { describe, expect, it } from "vitest";
import { PRESET_CHARACTERS as CAST } from "@/core/characters";
import { mockStory, MOCK_TEMPLATES } from "@/core/mock-stories";
import { buildStoryPrompt, pickSpark, storyJsonSchema, type StoryRequest } from "@/core/prompt";
import { checkStory, findRepeat, parseStory, similarity, StoryError, type Story } from "@/core/story";
import { writeStory } from "@/server/ai/write-story";
import { AiError, chatProvider, checkBaseUrl, type AiProvider } from "@/server/ai/providers";

export const request = (o: Partial<StoryRequest> = {}): StoryRequest => ({ category: "office", language: "en", durationSec: 40, cast: CAST, recent: [], seed: 3, ...o });
const good = () => structuredClone(mockStory(request()));
const issuesOf = (s: unknown) => { try { parseStory(s, CAST); return []; } catch (e) { return (e as StoryError).issues.map((i) => i.message); } };

describe("story validation", () => {
  it("accepts every development script for every lead", () => { for (let i = 0; i < CAST.length; i++) for (let t = 0; t < MOCK_TEMPLATES.length; t++) expect(issuesOf(mockStory(request({ seed: i, recent: MOCK_TEMPLATES.slice(0, t).map((f) => f([CAST[0]!, CAST[1]!], request())).map((s) => ({ title: s.title, summary: s.summary })) })))).toEqual([]); });
  it("parses JSON wrapped in prose and code fences", () => expect(parseStory("Sure!\n```json\n" + JSON.stringify(good()) + "\n```", CAST).title).toBe(good().title));
  it("rejects non-JSON and truncated JSON", () => { expect(issuesOf("I cannot help")[0]).toMatch(/No JSON/); expect(issuesOf(JSON.stringify(good()).slice(0, -40) + "}")[0]).toMatch(/Invalid JSON/); });
  it("rejects values the engine cannot animate", () => { const s = good(); (s.scenes[0]!.beats[0] as { action: string }).action = "teleport"; expect(issuesOf(s)).toHaveLength(1); });
  it("rejects unknown characters and characters acting off stage", () => { const s = good(); s.characters.push("shrek"); s.scenes[0]!.beats[0]!.character = "mr_whiskers"; expect(issuesOf(s).join()).toMatch(/Unknown character "shrek".*acts without being/); });
  it("rejects two characters standing in one spot", () => { const s = good(); s.scenes[1]!.staging[1]!.position = s.scenes[1]!.staging[0]!.position; expect(issuesOf(s)[0]).toMatch(/same position/); });
  it("enforces the hook and the running time", () => {
    const slow = good(); slow.scenes[0]!.beats[0] = { ...slow.scenes[0]!.beats[0]!, text: null, pauseAfterMs: 2500 }; expect(issuesOf(slow)[0]).toMatch(/first 3 seconds/);
    const short = good(); short.scenes = short.scenes.slice(0, 1); expect(issuesOf(short).join()).toMatch(/at least 30s/);
    const long = good(); long.scenes = [...long.scenes, ...long.scenes]; expect(checkStory(long as Story, CAST).map((i) => i.message).join()).toMatch(/below 60s/);
  });
  it("converts empty dialogue to a silent beat", () => { const s = good(); s.scenes[0]!.beats[1]!.text = " "; expect(parseStory(s, CAST).scenes[0]!.beats[1]!.text).toBeNull(); });
});

describe("originality", () => {
  it("spots retellings but not unrelated stories that share the cast", () => {
    const past = [{ title: "The Fake Plant", summary: "Bilal waters a houseplant every day for a year before Sana discovers it is plastic." }];
    expect(findRepeat({ title: "Plastic Love", summary: "After watering the houseplant for a whole year, Bilal learns the plant is plastic." }, past, ["Bilal", "Sana"])).toBeTruthy();
    expect(findRepeat({ title: "Lift Off", summary: "Bilal and Sana are stuck in an elevator with a man who narrates everything." }, past, ["Bilal", "Sana"])).toBeNull();
  });
  it("is symmetric", () => expect(similarity("the last samosa goes missing today", "missing samosa mystery today")).toBe(similarity("missing samosa mystery today", "the last samosa goes missing today")));
});

describe("prompt", () => {
  it("includes the cast, the schema, the language rules and past ideas", () => {
    const p = buildStoryPrompt(request({ language: "hinglish", recent: [{ title: "Old One", summary: "About a goat" }] }));
    expect(p.user).toContain("mr_whiskers"); expect(p.user).toContain("Old One"); expect(p.user).toContain("Latin letters"); expect(p.system).toContain('"punch_in"');
    // Groq's free tier allows about 8,000 tokens a minute including the reply.
    expect((p.system.length + p.user.length) / 3.6).toBeLessThan(3800);
  });
  it("rotates the kind of ending and sets content limits", () => {
    expect(new Set(Array.from({ length: 200 }, (_, i) => pickSpark(i * 104729).ending)).size).toBeGreaterThan(6);
    const p = buildStoryPrompt(request({}));
    expect(p.user).toMatch(/Kind of ending for this episode: \S/); expect(p.system).toMatch(/not fixed outcomes/); expect(p.system).toMatch(/No real medical, legal, financial/);
  });
  it("varies its spark", () => expect(new Set(Array.from({ length: 60 }, (_, i) => JSON.stringify(pickSpark(i * 7919)))).size).toBeGreaterThan(40));
  it("produces a schema object", () => expect(storyJsonSchema()).toMatchObject({ type: "object" }));
});

describe("writeStory", () => {
  const scripted = (...replies: (string | Error)[]): AiProvider & { calls: number; last: string } => ({ label: "P", calls: 0, last: "", async complete(m) { this.last = m.at(-1)!.content; const r = replies[this.calls++]!; if (r instanceof Error) throw r; return r; } });
  const sleep = async () => {};
  it("feeds validation errors back and accepts the correction", async () => {
    const bad = good(); bad.characters = ["nobody"]; const p = scripted(JSON.stringify(bad), JSON.stringify(good()));
    expect((await writeStory({ request: request(), providers: [p], sleep })).story.title).toBe(good().title); expect(p.last).toContain('Unknown character "nobody"');
  });
  it("refuses a repeated idea", async () => {
    const p = scripted(JSON.stringify(good()), JSON.stringify(good()), JSON.stringify(good()));
    await expect(writeStory({ request: request({ recent: [{ title: good().title, summary: good().summary }] }), providers: [p], sleep })).rejects.toThrow(/repeated an earlier idea/); expect(p.last).toContain("completely different");
  });
  it("moves to the next provider when a key is bad or quota is gone", async () => {
    const a = scripted(new AiError("bad key", 401)), b = scripted(new AiError("quota", 429)), c = scripted(JSON.stringify(good()));
    await writeStory({ request: request(), providers: [a, b, c], sleep }); expect([a.calls, b.calls, c.calls]).toEqual([1, 1, 1]);
  });
  it("retries temporary failures and honours retry-after", async () => { const p = scripted(new AiError("busy", 503), new AiError("slow down", 429, 4), JSON.stringify(good())); const waits: number[] = []; await writeStory({ request: request(), providers: [p], sleep: async (ms) => { waits.push(ms); } }); expect(waits).toEqual([2000, 4000]); });
  it("explains what to do when nothing is configured", async () => { await expect(writeStory({ request: request(), providers: [] })).rejects.toThrow(/AI Providers page/); });
});

describe("chat adapter", () => {
  const cfg = { label: "X", baseUrl: "https://x.test/v1/", model: "m", apiKey: "k" };
  it("sends the OpenAI format", async () => {
    let seen: [string, RequestInit] | undefined;
    const p = chatProvider(cfg, (async (u: string, i: RequestInit) => { seen = [u, i]; return Response.json({ choices: [{ message: { content: "{}" } }] }); }) as typeof fetch);
    expect(await p.complete([{ role: "user", content: "hi" }], null)).toBe("{}"); expect(seen![0]).toBe("https://x.test/v1/chat/completions"); expect(JSON.parse(seen![1].body as string)).toMatchObject({ model: "m", response_format: { type: "json_object" } });
  });
  it("turns provider errors into readable messages", async () => {
    const p = chatProvider(cfg, (async () => new Response('[{"error":{"message":"Quota exceeded"}}]', { status: 429, headers: { "retry-after": "7" } })) as typeof fetch);
    await expect(p.complete([], null)).rejects.toMatchObject({ status: 429, retryAfterSec: 7, message: expect.stringMatching(/free-tier limit.*Quota exceeded/) });
  });
  it("blocks private hosts in production", () => { for (const u of ["http://api.test/v1", "https://127.0.0.1/v1", "https://localhost", "https://[::1]/", "https://db.internal/v1", "https://169.254.169.254/latest", "https://u:p@x.com"]) expect(checkBaseUrl(u, true), u).toBeTruthy(); expect(checkBaseUrl("https://api.mistral.ai/v1", true)).toBeNull(); expect(checkBaseUrl("http://localhost:11434/v1", false)).toBeNull(); });
});

describe("provider fallback", () => {
  it("moves to the next provider when the first is overloaded", async () => {
    const busy: AiProvider = { label: "Busy", complete: async () => { throw new AiError("Busy: This model is currently experiencing high demand.", 503); } };
    const lite: AiProvider = { label: "Lite", complete: async () => JSON.stringify(good()) };
    const r = await writeStory({ request: request(), providers: [busy, lite], sleep: async () => {} });
    expect(r.provider).toBe("Lite");
  });
});
