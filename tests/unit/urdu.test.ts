import { describe, expect, it, vi } from "vitest";
import { PRESET_CHARACTERS as CAST } from "@/core/characters";
import { metadataFromStory } from "@/core/metadata";
import { mockStory } from "@/core/mock-stories";
import { buildStoryPrompt } from "@/core/prompt";
import { checkStory, parseStory } from "@/core/story";
import { buildTimeline, timeWords } from "@/core/timeline";
import { KOKORO_URDU, providerForSettings, speechStyle, URDU_NEEDS_GEMINI_KEY, voiceOptionsFor, voiceProblem } from "@/core/tts-languages";
import { TtsError } from "@/engine/audio/tts/types";
import { spokenLanguageNote, withHindiFallback } from "@/engine/audio/tts/urdu";
import { balanceLines, isRtl, placeWords, wrapWords } from "@/engine/text-layout";
import { request } from "./helpers";

const URDU = /[\u0600-\u06FF]/;

describe("Urdu story prompt", () => {
  it("asks for Urdu script, spoken Urdu and English search keywords, and keeps the monetization rules", () => {
    const p = buildStoryPrompt(request({ language: "ur" }));
    expect(p.user).toContain('Language value: "ur"'); expect(p.user).toMatch(/Urdu script/); expect(p.user).toMatch(/natural spoken Urdu/); expect(p.user).toMatch(/English search keywords/);
    expect(p.user).toMatch(/cast names written in Urdu script/); expect(p.user).not.toMatch(/Devanagari script\. Title/);
    expect(p.system).toMatch(/must be original/); expect(p.system).toMatch(/Nothing distressing/); expect(p.system).toMatch(/No real medical, legal, financial/); expect(p.user).toMatch(/Kind of ending for this episode: \S/);
    expect((p.system.length + p.user.length) / 3.6).toBeLessThan(3800);
  });
  it("is chosen only for Urdu", () => {
    for (const language of ["en", "hi", "hinglish"] as const) expect(buildStoryPrompt(request({ language })).user).not.toMatch(/Urdu script/);
  });
  it("the Urdu mock story is valid, written in Urdu script, and gets English keywords on YouTube", () => {
    const s = mockStory(request({ language: "ur" }));
    expect(parseStory(JSON.stringify(s), CAST).language).toBe("ur"); expect(checkStory(s, CAST)).toEqual([]);
    for (const b of s.scenes.flatMap((x) => x.beats)) if (b.text) { expect(b.text).toMatch(URDU); expect(b.text).not.toMatch(/[A-Za-z\u0900-\u097F]/); }
    expect(s.title).toMatch(URDU); const m = metadataFromStory(s); expect(m.tags).toContain("urdu cartoon"); expect(m.tags.some((t) => URDU.test(t))).toBe(true);
    const tl = buildTimeline(s); expect(tl.dialogue.length).toBeGreaterThan(5);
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
  const ok = (l: string) => Promise.resolve(`audio:${l}`);
  it("speaks Urdu when Gemini can", async () => {
    const say = vi.fn(ok); expect(await withHindiFallback("ur", say)).toEqual({ result: "audio:ur", language: "ur" }); expect(say.mock.calls).toEqual([["ur"]]);
  });
  it("retries a failed or refused Urdu line as Hindi from the same request", async () => {
    for (const err of [new TtsError("Gemini TTS returned no audio", 502), new TtsError("Unsupported language", 400), new Error("network down")]) {
      const say = vi.fn((l: string) => (l === "ur" ? Promise.reject(err) : ok(l)));
      expect(await withHindiFallback("ur", say)).toEqual({ result: "audio:hi", language: "hi" }); expect(say.mock.calls).toEqual([["ur"], ["hi"]]);
    }
  });
  it("does not retry when the problem is the key, the quota or access", async () => {
    for (const status of [409, 429, 404]) {
      const say = vi.fn(() => Promise.reject(new TtsError("nope", status)));
      await expect(withHindiFallback("ur", say)).rejects.toThrow("nope"); expect(say).toHaveBeenCalledTimes(1);
    }
  });
  it("fails clearly when Hindi fails too, and never falls back to English", async () => {
    const say = vi.fn((l: string) => Promise.reject(new TtsError(`no ${l}`, 502)));
    await expect(withHindiFallback("ur", say)).rejects.toThrow("Gemini could not voice this line in Urdu (no ur) or in Hindi (no hi)"); expect(say.mock.calls.flat()).toEqual(["ur", "hi"]);
  });
  it("speaks other languages once, as asked", async () => {
    const say = vi.fn((l: string) => (l === "en" ? Promise.reject(new TtsError("down", 502)) : ok(l)));
    await expect(withHindiFallback("en", say)).rejects.toThrow("down"); expect(say).toHaveBeenCalledTimes(1);
  });
  it("records which language the lines were spoken in", () => {
    expect(spokenLanguageNote("ur", ["ur", "hi", "ur"])).toBe("Voices: 2 generated lines spoken in Urdu, 1 in Hindi because Gemini could not speak Urdu for them");
    expect(spokenLanguageNote("ur", ["ur", "ur"])).toBe("Voices: all 2 generated lines spoken in Urdu");
    expect(spokenLanguageNote("en", ["en"])).toBeNull(); expect(spokenLanguageNote("ur", [])).toBeNull();
  });
});

describe("right-to-left captions", () => {
  const measure = (s: string) => [...s].length * 10;
  it("detects Urdu text", () => { expect(isRtl("کیا حال ہے؟")).toBe(true); expect(isRtl("Hello")).toBe(false); expect(isRtl("नमस्ते")).toBe(false); });
  it("places the first Urdu word at the right edge and continues leftwards, centred", () => {
    const xs = placeWords([40, 20, 30], 10, true); // total 110, so the line spans -55..55
    expect(xs).toEqual([15, -15, -55]); expect(xs[0]! + 40).toBe(55);
    expect(placeWords([40, 20, 30], 10, false)).toEqual([-55, -5, 25]);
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
