import { describe, expect, it } from "vitest";
import { estimateSpeechSec } from "@/core/story";
import { durationOf } from "@/engine/audio/pcm";
import { forceSplit, splitOnSilences } from "@/engine/audio/split";
import { narrate, splitSentences } from "@/engine/audio/tts/narrate";
import { speechWithGaps } from "./speech";

const LINES = ["خبردار! کوئی میرے پودے کے پاس سانس نہ لے۔", "پورا ایک سال ہو گیا۔", "میرے ہاتھ میں جادو ہے۔ پودے میری عزت کرتے ہیں۔"];
const pcm = (samples: Float32Array) => ({ samples, sampleRate: 24000 });

describe("splitting a batch on silences", () => {
  it("cuts a recording with long pauses into exactly one piece per line, in order", () => {
    const { parts, sure } = splitOnSilences(pcm(speechWithGaps(LINES)), LINES)!;
    expect(parts).toHaveLength(3); expect(sure).toBe(true);
    parts.forEach((p, i) => expect(Math.abs(durationOf(p) - estimateSpeechSec(LINES[i]!))).toBeLessThan(0.15));
  });
  it("gives up when there are fewer pauses than lines", () => {
    expect(splitOnSilences(pcm(speechWithGaps(LINES.slice(0, 2))), LINES)).toBeNull();
  });
  it("gives up when a pause inside a line is nearly as long as the pauses between lines", () => {
    // The third line is read with a 0.7 s pause in its middle; the pauses between lines are 0.8 s.
    const recording = speechWithGaps([LINES[0]!, LINES[1]!, "میرے ہاتھ میں جادو ہے۔", "پودے میری عزت کرتے ہیں۔"], [0.8, 0.8, 0.7]);
    expect(splitOnSilences(pcm(recording), LINES)).toBeNull();
    expect(splitOnSilences(pcm(speechWithGaps([LINES[0]!, LINES[1]!, "میرے ہاتھ میں جادو ہے۔", "پودے میری عزت کرتے ہیں۔"], [1.5, 1.5, 0.3])), LINES)?.parts).toHaveLength(3); // a short pause inside a line is fine
  });
  it("gives up when a piece is far from its expected length", () => {
    expect(splitOnSilences(pcm(speechWithGaps(["ایک", "دو"])), ["ایک", "یہ ایک بہت ہی لمبا جملہ ہے جس میں بہت سارے الفاظ ہیں اور اور بھی"])).toBeNull();
  });
  it("one line is just trimmed", () => { expect(splitOnSilences(pcm(speechWithGaps([LINES[0]!])), [LINES[0]!])?.parts).toHaveLength(1); });
  it("gives up on a shifted cut: the right number of pauses, but in the wrong places", () => {
    // The model read the lines as [long, short, short] while the texts are [short, short, long]: every cut is confident
    // but wrong. The share of the recording each piece takes no longer matches its share of the letters.
    const shortA = "ہاں۔", shortB = "نہیں۔", long = "میرے ہاتھ میں جادو ہے، پودے میری عزت کرتے ہیں اور ہر صبح مجھے سلام کرتے ہیں۔";
    expect(splitOnSilences(pcm(speechWithGaps([long, shortA, shortB])), [shortA, shortB, long])).toBeNull();
    // A line said with a pause in its middle while two others ran together: still n-1 gaps, wrong pieces.
    const a = "پورا ایک سال ہو گیا ہے۔", b = "کوئی میرے پودے کے پاس سانس نہ لے۔", c = "پودے میری عزت کرتے ہیں۔";
    expect(splitOnSilences(pcm(speechWithGaps([`${a} ${b}`, "پودے میری", "عزت کرتے ہیں۔"])), [a, b, c])).toBeNull();
  });
  it("marks a cut with a small margin as not sure, so its pieces are used but not kept", () => {
    // The pause inside the third line (0.55 s) is over half as long as the pauses between lines (0.9 s).
    const cut = splitOnSilences(pcm(speechWithGaps([LINES[0]!, LINES[1]!, "میرے ہاتھ میں جادو ہے۔", "پودے میری عزت کرتے ہیں۔"], [0.9, 0.9, 0.55])), LINES);
    expect(cut?.parts).toHaveLength(3); expect(cut?.sure).toBe(false);
  });
});

describe("narrator mode", () => {
  it("splits a script into sentences at Urdu, Hindi and Latin full stops", () => {
    expect(splitSentences("یہ فون ہے۔ کیا یہ اچھا ہے؟\nہاں! It works. यह ठीक है।")).toEqual(["یہ فون ہے۔", "کیا یہ اچھا ہے؟", "ہاں!", "It works.", "यह ठीक है।"]);
  });
  it("voices the whole script in one request and returns one clip per sentence", async () => {
    let calls = 0; const script = LINES.join(" ");
    const out = await narrate(script, async (sentences) => { calls++; return pcm(speechWithGaps(sentences)); });
    expect(calls).toBe(1); expect(out!.map((x) => x.sentence)).toEqual(splitSentences(script)); expect(out!.length).toBe(5);
  });
  it("returns null when the cut is uncertain", async () => {
    expect(await narrate("ایک۔ دو۔ تین۔", async () => pcm(speechWithGaps(["ایک دو تین"])))).toBeNull();
  });
});

describe("the fallback cut for a batch read without clear pauses", () => {
  it("still gives one piece per line, near each line's length, marked not sure", () => {
    // Short 0.25 s pauses: too short for splitOnSilences, which gives up.
    const rec = pcm(speechWithGaps(LINES, 0.25));
    expect(splitOnSilences(rec, LINES)).toBeNull();
    const cut = forceSplit(rec, LINES)!;
    expect(cut.sure).toBe(false); expect(cut.parts).toHaveLength(3);
    cut.parts.forEach((p, i) => expect(Math.abs(durationOf(p) - estimateSpeechSec(LINES[i]!))).toBeLessThan(0.6));
  });
  it("cuts a recording with no pauses at all into the right number of pieces", () => {
    const rec = pcm(speechWithGaps(LINES, 0)), cut = forceSplit(rec, LINES)!;
    expect(cut.parts).toHaveLength(3); for (const p of cut.parts) expect(durationOf(p)).toBeGreaterThan(0.5);
  });
  it("gives up on a recording far too short or long for the text", () => {
    expect(forceSplit(pcm(speechWithGaps(["ایک"])), LINES)).toBeNull();
    expect(forceSplit(pcm(speechWithGaps([...LINES, ...LINES, ...LINES, ...LINES])), LINES.slice(0, 2))).toBeNull();
  });
});
