import { describe, expect, it, vi } from "vitest";
import { PRESET_CHARACTERS as CAST } from "@/core/characters";
import { metadataFromStory } from "@/core/metadata";
import { mockStory } from "@/core/mock-stories";
import { buildStoryPrompt } from "@/core/prompt";
import { checkStory, parseStory } from "@/core/story";
import { buildTimeline, timeWords } from "@/core/timeline";
import { classifyGeminiFailure, geminiFailureMessage, KOKORO_URDU, providerForSettings, speechStyle, takeProvider, takeSpokenAs, TTS_FAILURE_STATUS, URDU_NEEDS_GEMINI_KEY, voiceOptionsFor, voiceProblem } from "@/core/tts-languages";
import { TtsError } from "@/engine/audio/tts/types";
import { afterUrduFailure, spokenLanguageNote, withHindiFallback } from "@/engine/audio/tts/urdu";
import { balanceLines, isRtl, placeWords, wrapWords } from "@/engine/text-layout";
import { request } from "./helpers";

const URDU = /[\u0600-\u06FF]/;

describe("Urdu story prompt", () => {
  it("asks for Urdu script, spoken Urdu and English search keywords, and keeps the monetization rules", () => {
    const p = buildStoryPrompt(request({ language: "ur" }));
    expect(p.user).toContain('Language value: "ur"'); expect(p.user).toMatch(/Urdu script/); expect(p.user).toMatch(/natural spoken Urdu/); expect(p.user).toMatch(/English search keywords/);
    expect(p.user).toMatch(/cast names written in Urdu script/); expect(p.user).not.toMatch(/Devanagari script\. Title/); expect(p.system).toMatch(/title, summary, metadata\.description, tags and hashtags are always in plain English/);
    expect(p.system).toMatch(/must be original/); expect(p.system).toMatch(/Nothing distressing/); expect(p.system).toMatch(/No real medical, legal, financial/); expect(p.user).toMatch(/Kind of ending for this episode: \S/);
    expect((p.system.length + p.user.length) / 3.6).toBeLessThan(3800);
  });
  it("is chosen only for Urdu", () => {
    for (const language of ["en", "hi", "hinglish"] as const) expect(buildStoryPrompt(request({ language })).user).not.toMatch(/Urdu script/);
  });
  it("the Urdu mock story is valid, speaks in Urdu script, and has an English title, description and tags", () => {
    const s = mockStory(request({ language: "ur" }));
    expect(parseStory(JSON.stringify(s), CAST).language).toBe("ur"); expect(checkStory(s, CAST)).toEqual([]);
    for (const b of s.scenes.flatMap((x) => x.beats)) if (b.text) { expect(b.text).toMatch(URDU); expect(b.text).not.toMatch(/[A-Za-z\u0900-\u097F]/); }
    const m = metadataFromStory(s); expect(m.tags).toContain("urdu cartoon"); for (const t of [m.title, m.description, ...m.tags]) expect(t).not.toMatch(URDU);
    const tl = buildTimeline(s); expect(tl.dialogue.length).toBeGreaterThan(5);
  });
  it("sends a story back when its title, description or tags are not in English", () => {
    const s = mockStory(request({ language: "ur" }));
    const bad = { ...s, title: "ماہر کا خفیہ کوپن | Urdu Cartoon", metadata: { ...s.metadata, description: "मज़ेदार कार्टून", tags: [...s.metadata.tags, "کارٹون"] } };
    expect(checkStory(bad, CAST).map((i) => i.path)).toEqual(["title", "metadata.description", `metadata.tags[${s.metadata.tags.length}]`]);
    expect(checkStory({ ...s, title: "Café Chaos | Urdu Cartoon" }, CAST)).toEqual([]);
  });
  it("sends back a story that jokes about suicide, in Urdu or English", () => {
    const s = mockStory(request({ language: "ur" })), [scene] = s.scenes, beat = scene!.beats.findIndex((b) => b.text);
    const withLine = (text: string) => ({ ...s, scenes: [{ ...scene!, beats: scene!.beats.map((b, i) => (i === beat ? { ...b, text } : b)) }, ...s.scenes.slice(1)] });
    expect(checkStory(withLine("دکاندار نے خودکشی کے شوق میں دکان دے دی۔"), CAST).map((i) => i.path)).toEqual([`scenes[0].beats[${beat}]`]);
    expect(checkStory(withLine("He nearly committed suicide over a coupon"), CAST).length).toBe(1);
    expect(checkStory(withLine("یہ لو ہمارا آفیشل کوپن۔"), CAST)).toEqual([]);
  });
  it("pauses longer after an Urdu full stop", () => {
    const [a, b, c] = timeWords("ایک دو۔ تین،", 0, 3); expect(b!.end - b!.start).toBeGreaterThan(a!.end - a!.start); expect(c!.end).toBe(3);
  });
});

describe("Urdu voices", () => {
  it("refuses Kokoro, needs a Gemini key for Gemini, and allows babble", () => {
    expect(voiceProblem("ur", "kokoro", true)).toBe(KOKORO_URDU);
    expect(voiceProblem("ur", "gemini", false)).toBe(URDU_NEEDS_GEMINI_KEY); expect(URDU_NEEDS_GEMINI_KEY).toMatch(/AI Providers/);
    expect(voiceProblem("ur", "gemini", true)).toBeNull(); expect(voiceProblem("ur", "babble", false)).toBeNull();
    expect(voiceProblem("hi", "kokoro", true)).toMatch(/cannot speak this language/); expect(voiceProblem("en", "gemini", false)).toBeNull();
  });
  it("switches a Kokoro channel moved to Urdu over to Gemini, but refuses Kokoro picked for Urdu", () => {
    expect(providerForSettings("ur", "kokoro", false)).toBe("gemini"); expect(providerForSettings("ur", "kokoro", true)).toBeNull();
    expect(providerForSettings("ur", "babble", true)).toBe("babble"); expect(providerForSettings("en", "kokoro", true)).toBe("kokoro");
  });
  it("hides Kokoro from the pickers only for Urdu", () => {
    expect(voiceOptionsFor("ur", ["kokoro", "gemini", "babble"])).toEqual(["gemini", "babble"]); expect(voiceOptionsFor("en", ["kokoro", "gemini"])).toEqual(["kokoro", "gemini"]);
  });
  it("asks Gemini for Pakistani Urdu, and for Hindi when reading Urdu script as the fallback", () => {
    expect(speechStyle("ur", "سلام")).toMatch(/ur-PK/); expect(speechStyle("hi", "سلام")).toMatch(/hi-IN.*Urdu-script/); expect(speechStyle("hi", "नमस्ते")).toBe("lively conversational Hindi");
  });
});

describe("Hindi fallback", () => {
  const ok = (l: string) => Promise.resolve(`audio:${l}`), fail = (reason?: string, status = 502) => new TtsError(`failed: ${reason}`, status, reason);
  it("speaks Urdu when Gemini can", async () => {
    const say = vi.fn(ok); expect(await withHindiFallback("ur", say)).toEqual({ result: "audio:ur", language: "ur" }); expect(say.mock.calls).toEqual([["ur"]]);
  });
  it("reads a refused or silent Urdu line as Hindi from the same request", async () => {
    for (const err of [fail("refused", 422), fail("no_audio")]) {
      const say = vi.fn((l: string) => (l === "ur" ? Promise.reject(err) : ok(l)));
      expect(await withHindiFallback("ur", say)).toEqual({ result: "audio:hi", language: "hi" }); expect(say.mock.calls).toEqual([["ur"], ["hi"]]);
    }
  });
  it("retries Urdu once when Gemini is unavailable or unreachable, then Hindi", async () => {
    for (const err of [fail("unavailable", 503), new Error("Failed to fetch")]) {
      let n = 0; const flaky = vi.fn((l: string) => (l === "ur" && n++ === 0 ? Promise.reject(err) : ok(l)));
      expect(await withHindiFallback("ur", flaky)).toEqual({ result: "audio:ur", language: "ur" }); expect(flaky.mock.calls).toEqual([["ur"], ["ur"]]);
      const down = vi.fn((l: string) => (l === "ur" ? Promise.reject(err) : ok(l)));
      expect(await withHindiFallback("ur", down)).toEqual({ result: "audio:hi", language: "hi" }); expect(down.mock.calls).toEqual([["ur"], ["ur"], ["hi"]]);
    }
  });
  it("never tries Hindi for a bad key, quota, missing model, missing key or our own refusals", async () => {
    for (const err of [fail("auth", 403), fail("quota", 429), fail("config"), fail("no_key", 409), fail(undefined, 404), fail(undefined, 429), new DOMException("Cancelled", "AbortError")]) {
      const say = vi.fn(() => Promise.reject(err));
      await expect(withHindiFallback("ur", say)).rejects.toBe(err); expect(say).toHaveBeenCalledTimes(1);
    }
  });
  it("classifies each next step", () => {
    expect(["refused", "no_audio", "unavailable", "auth", "quota", "config", "no_key"].map((r) => afterUrduFailure(fail(r)))).toEqual(["hindi", "hindi", "retry", "stop", "stop", "stop", "stop"]);
  });
  it("skips Urdu for a line already known to need Hindi", async () => {
    const say = vi.fn(ok); expect(await withHindiFallback("ur", say, { hindiFirst: true })).toEqual({ result: "audio:hi", language: "hi" }); expect(say.mock.calls).toEqual([["hi"]]);
  });
  it("fails clearly when Hindi fails too, and never falls back to English", async () => {
    const say = vi.fn((l: string) => Promise.reject(new TtsError(`no ${l}`, 422, "refused")));
    await expect(withHindiFallback("ur", say)).rejects.toThrow("This line could not be voiced in Urdu (no ur) or in Hindi (no hi)"); expect(say.mock.calls.flat()).toEqual(["ur", "hi"]);
  });
  it("speaks other languages once, as asked", async () => {
    const say = vi.fn((l: string) => (l === "en" ? Promise.reject(fail("refused", 422)) : ok(l)));
    await expect(withHindiFallback("en", say)).rejects.toThrow("refused"); expect(say).toHaveBeenCalledTimes(1);
  });
  it("records which language the lines were spoken in", () => {
    expect(spokenLanguageNote("ur", ["ur", "hi", "ur"])).toBe("Voices: 2 generated lines spoken in Urdu, 1 in Hindi because they could not be voiced in Urdu");
    expect(spokenLanguageNote("ur", ["ur", "ur"])).toBe("Voices: all 2 generated lines spoken in Urdu");
    expect(spokenLanguageNote("en", ["en"])).toBeNull(); expect(spokenLanguageNote("ur", [])).toBeNull();
  });
});

describe("Gemini failure reasons", () => {
  it("tells a bad key, quota and missing model apart from a refusal and an outage", () => {
    expect(classifyGeminiFailure(400, "API key not valid. Please pass a valid API key.")).toBe("auth");
    expect(classifyGeminiFailure(403, "The caller does not have permission")).toBe("auth"); expect(classifyGeminiFailure(401, "x")).toBe("auth");
    expect(classifyGeminiFailure(429, "x")).toBe("quota"); expect(classifyGeminiFailure(400, "Resource has been exhausted (e.g. check quota).")).toBe("quota");
    expect(classifyGeminiFailure(404, "models/x is not found")).toBe("config");
    expect(classifyGeminiFailure(400, "Unsupported language")).toBe("refused");
    for (const st of [0, 408, 500, 503]) expect(classifyGeminiFailure(st, "x")).toBe("unavailable");
    // The status decides before the text: a quota or outage reply that mentions the key or permission is not a key problem.
    expect(classifyGeminiFailure(429, "Quota exceeded for this API key")).toBe("quota"); expect(classifyGeminiFailure(503, "The service is unavailable for this API key; permission check skipped")).toBe("unavailable");
    expect(TTS_FAILURE_STATUS.auth).toBe(403); expect(geminiFailureMessage("auth", "API key not valid")).toMatch(/AI Providers/);
  });
  it("saves the language of a Hindi take with its provider", () => {
    expect(takeProvider("gemini", "hi")).toBe("gemini:hi"); expect(takeProvider("gemini", null)).toBe("gemini");
    expect(takeSpokenAs("gemini:hi")).toBe("hi"); expect(takeSpokenAs("gemini")).toBeNull(); expect(takeSpokenAs(null)).toBeNull();
  });
});

describe("right-to-left captions", () => {
  const measure = (s: string) => [...s].length * 10;
  it("detects Urdu text", () => { expect(isRtl("کیا حال ہے؟")).toBe(true); expect(isRtl("Hello")).toBe(false); expect(isRtl("नमस्ते")).toBe(false); });
  it("places the first Urdu word at the right edge and continues leftwards, centred", () => {
    const xs = placeWords(["ایک", "دو", "تین"], [40, 20, 30], 10, true); // total 110, so the line spans -55..55
    expect(xs).toEqual([15, -15, -55]); expect(xs[0]! + 40).toBe(55);
    expect(placeWords(["a", "b", "c"], [40, 20, 30], 10, false)).toEqual([-55, -5, 25]);
  });
  it("keeps English words and numbers inside an Urdu line in their own left-to-right order", () => {
    // "میرا iPhone 15 Pro ہے": میرا at the right edge, then the run "iPhone 15 Pro" reading left to right, then ہے at the left.
    const words = ["میرا", "iPhone", "15", "Pro", "ہے"], xs = placeWords(words, [40, 60, 20, 30, 20], 10, true); // total 210: -105..105
    expect(xs).toEqual([65, -75, -5, 25, -105]);
    expect(xs[1]! < xs[2]! && xs[2]! < xs[3]!).toBe(true);
  });
  it("breaks a long Urdu caption into two balanced lines in reading order", () => {
    const words = "یہ بہت لمبا جملہ ہے جو دو لائنوں میں ٹوٹے گا".split(" "), width = (ws: string[]) => ws.reduce((a, w) => a + measure(w), 0) + 10 * (ws.length - 1);
    const lines = balanceLines(words, width, 200);
    expect(lines).toHaveLength(2); expect(lines.flat()).toEqual(words); expect(Math.abs(width(lines[0]!) - width(lines[1]!))).toBeLessThan(60);
    expect(balanceLines(["چھوٹا"], width, 10)).toEqual([["چھوٹا"]]);
  });
  it("wraps an Urdu title card by words", () => {
    expect(wrapWords("پودا تو نقلی نکلا | Urdu Cartoon", measure, 130)).toEqual(["پودا تو نقلی", "نکلا | Urdu", "Cartoon"]);
  });
});
