import { PRESET_CHARACTERS } from "@/core/characters";
import { explainerToStory, type ExplainerRequest } from "@/core/explainer";
import { mockExplainer, mockStory } from "@/core/mock-stories";
import type { Graphic } from "@/core/story";
import { buildTimeline, timeWords } from "@/core/timeline";
import { ACTIONS, BACKGROUNDS, EXPRESSIONS } from "@/core/vocab";
import { paintBackground } from "@/engine/backgrounds";
import { poseFor } from "@/engine/pose";
import { drawGraphicScene } from "@/engine/graphics/explainer";
import { CAPTION_SAFE_BOTTOM, drawCaption, layoutCaption, loadFonts, needsRtlFont, renderFrame } from "@/engine/renderer";
import { buildCharacter } from "@/engine/rig";
import { paint } from "@/engine/shapes";

const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!; x.fillStyle = "#cfe3f2"; x.fillRect(0, 0, w, h); return [c, x] as const; };
export const api = {
  async cast() {
    const [c, x] = canvas(1750, 1500);
    PRESET_CHARACTERS.forEach((p, i) => { x.save(); x.translate(125 + i * 250, 640); paint(x, buildCharacter(p.appearance, poseFor("idle", "happy", 0.4))); x.restore(); });
    EXPRESSIONS.forEach((e, i) => { x.save(); x.translate(90 + i * 174, 1480); x.scale(1.2, 1.2); paint(x, buildCharacter(PRESET_CHARACTERS[i % 7]!.appearance, poseFor("idle", e, 0.4))); x.restore(); });
    return c.toDataURL("image/jpeg", 0.85);
  },
  async actions(i: number) {
    const [c, x] = canvas(1800, 1350);
    ACTIONS.forEach((a, n) => { x.save(); x.translate(190 + (n % 5) * 350, 400 + Math.floor(n / 5) * 450); x.scale(0.75, 0.75); paint(x, buildCharacter(PRESET_CHARACTERS[i]!.appearance, poseFor(a, "neutral", 0.9))); x.restore(); x.fillStyle = "#000"; x.font = "26px sans-serif"; x.fillText(a, 20 + (n % 5) * 350, 440 + Math.floor(n / 5) * 450); });
    return c.toDataURL("image/jpeg", 0.85);
  },
  async backgrounds() {
    await loadFonts(); const [c, x] = canvas(1620, 960);
    BACKGROUNDS.forEach((b, i) => { x.save(); x.beginPath(); x.rect((i % 6) * 270, Math.floor(i / 6) * 480, 270, 480); x.clip(); x.translate((i % 6) * 270, Math.floor(i / 6) * 480); x.scale(0.25, 0.25); paintBackground(x, b); x.restore(); });
    return c.toDataURL("image/jpeg", 0.85);
  },
  async frames(seed: number, times: number[]) {
    await loadFonts();
    const story = mockStory({ category: "everyday", language: "en", durationSec: 40, cast: PRESET_CHARACTERS, recent: [], seed }), tl = buildTimeline(story);
    const [c, x] = canvas(times.length * 400, 711), [f, fx] = canvas(1080, 1920);
    times.forEach((t, i) => { renderFrame(fx, { timeline: tl, cast: PRESET_CHARACTERS, title: story.title }, t); x.drawImage(f, i * 400, 0, 395, 711); });
    return c.toDataURL("image/jpeg", 0.88);
  },
  /** One frame of an Urdu episode with its caption and title card, plus proof that Nastaliq, not a fallback font, drew them. */
  async urdu() {
    await loadFonts("", true);
    const story = mockStory({ category: "everyday", language: "ur", durationSec: 40, cast: PRESET_CHARACTERS, recent: [], seed: 0 }), tl = buildTimeline(story), clip = tl.dialogue[1]!, t = Math.min(2.2, (clip.audioStart + clip.audioEnd) / 2);
    const frame = (subtitles: boolean) => { const [f, fx] = canvas(1080, 1920); renderFrame(fx, { timeline: tl, cast: PRESET_CHARACTERS, title: story.title, subtitles }, t); return [f, fx.getImageData(0, 1300, 1080, 460).data] as const; };
    const [shown, a] = frame(true), [, b] = frame(false); let changed = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 60) changed++;
    const m = document.createElement("canvas").getContext("2d")!, width = (font: string) => { m.font = font; return m.measureText(clip.text).width; };
    // A caption long enough for two lines must stay above the Shorts player's bottom controls.
    // Caption groups are short, so Urdu rarely needs two lines; lay out a long one directly to prove it stays above the controls.
    const long = "ٹیکنالوجیکل بےوقوفیاں ہمیشہ مسکراہٹوں پریشانیوں کے ساتھ", words = timeWords(long, 0, 3), [, lx] = canvas(1080, 1920), layout = layoutCaption(lx, words, long), twoLines = layout.lines.length;
    lx.fillStyle = "#cfe3f2"; drawCaption(lx, layout, 0); const on = lx.getImageData(0, 0, 1080, 1920).data; let bottom = 0;
    for (let i = 0; i < on.length; i += 4) if (on[i] !== 0xcf || on[i + 1] !== 0xe3 || on[i + 2] !== 0xf2) bottom = Math.max(bottom, Math.floor(i / 4 / 1080));
    return { text: clip.text, at: t, twoLines, captionBottom: bottom, safeBottom: CAPTION_SAFE_BOTTOM, fontReady: document.fonts.check('700 80px "Noto Nastaliq Urdu"', clip.text), captionPixels: changed, nastaliqWidth: width('700 80px "Noto Nastaliq Urdu"'), fallbackWidth: width("700 80px monospace"), png: shown.toDataURL("image/png") };
  },
  /**
   * Tech (explainer) frames of the mock Wi-Fi episode: a contact sheet of every scene at four moments, and one full-size
   * frame per scene after its elements have entered. `edge` adds made-up graphics that stress the layouts.
   */
  async tech(language: "en" | "ur") {
    const r: ExplainerRequest = { topic: "internet", language, durationSec: 45, recent: [], seed: 0 };
    const story = explainerToStory(mockExplainer(r), r), tl = buildTimeline(story), input = { timeline: tl, cast: [], title: story.title };
    await loadFonts("", needsRtlFont(input));
    const fr = [0.08, 0.25, 0.45, 0.85], [sheet, sx] = canvas(fr.length * 270, tl.scenes.length * 480), [f, fx] = canvas(1080, 1920), full: string[] = [];
    tl.scenes.forEach((sc, i) => fr.forEach((k, j) => {
      renderFrame(fx, input, sc.start + (sc.end - sc.start) * k); sx.drawImage(f, j * 270, i * 480, 268, 478);
      if (j === 3) full.push(f.toDataURL("image/png"));
    }));
    return { sheet: sheet.toDataURL("image/png"), full, rtlFont: needsRtlFont(input), scenes: tl.scenes.map((s) => s.graphic?.layout) };
  },
  /** Graphics with too few labels, the most icons, long Urdu labels and a missing stat, drawn after they have entered. */
  async techEdge() {
    await loadFonts("", true);
    const g = (layout: Graphic["layout"], heading: string, icons: Graphic["icons"], labels: string[], stat: string | null = null, accent: Graphic["accent"] = "pink"): Graphic => ({ layout, heading, icons, labels, stat, accent });
    const cases = [
      g("steps", "Four steps, one label", ["laptop", "cloud", "server", "smartphone"], ["Only one"]),
      g("steps", "ڈیٹا کا سفر بہت لمبا ہوتا ہے کیونکہ یہ ہر جگہ جاتا ہے", ["laptop", "cloud", "server", "smartphone"], ["لیپ ٹاپ سے بھیجا گیا بہت لمبا پیغام", "کلاؤڈ", "سرور میں محفوظ کیا گیا ڈیٹا", "فون"], null, "blue"),
      g("cycle", "بیٹری کا چکر", ["battery", "zap", "smartphone", "clock"], ["چارج", "بجلی", "استعمال", "وقت"], null, "green"),
      g("compare", "Old vs New", ["monitor", "smartphone", "keyboard", "gamepad"], ["Desk", "Pocket", "Typing", "Playing games all day long"], null, "orange"),
      g("hero", "One Big Idea", ["rocket", "satellite", "globe", "signal"], ["Launch", "Orbit", "Earth", "Signal"], null, "purple"),
      g("stat", "آدھی دنیا آن لائن", ["globe"], ["لوگ انٹرنیٹ استعمال کرتے ہیں"], null, "teal"),
      g("list", "Phone Safety Tips", ["lock", "shield", "eye", "bug"], ["Use a screen lock", "Update apps", "Check permissions", "Avoid strange links"], null, "blue"),
      g("cycle", "Two-way", ["wifi", "antenna"], [], null, "orange"),
      g("cycle", "ڈیٹا کا پورا چکر", ["laptop", "cloud", "server", "smartphone"], ["لیپ ٹاپ سے بھیجا گیا پیغام", "کلاؤڈ میں محفوظ کیا گیا", "سرور میں محفوظ کیا گیا ڈیٹا", "فون پر واپس آنے والا"], null, "teal"),
      g("stat", "آدھی دنیا روزانہ انٹرنیٹ استعمال کرتی ہے اور یہ بڑھ رہا ہے", ["globe", "wifi", "signal"], ["دنیا بھر کے لوگ روزانہ انٹرنیٹ استعمال کرتے ہیں"], null, "purple"),
    ];
    const [sheet, sx] = canvas(5 * 270, 2 * 480), [f, fx] = canvas(1080, 1920), full: string[] = [];
    cases.forEach((c, i) => {
      fx.setTransform(1, 0, 0, 1, 0, 0); drawGraphicScene(fx, c, 6, 8, 6);
      sx.drawImage(f, (i % 5) * 270, Math.floor(i / 5) * 480, 268, 478); full.push(f.toDataURL("image/png"));
    });
    return { sheet: sheet.toDataURL("image/png"), full };
  },
  /** A fingerprint of a few comedy frames, to prove the comedy path draws exactly what it did. */
  async comedyHash() {
    await loadFonts();
    const story = mockStory({ category: "everyday", language: "en", durationSec: 40, cast: PRESET_CHARACTERS, recent: [], seed: 0 }), tl = buildTimeline(story), [f, fx] = canvas(1080, 1920);
    let h = 2166136261;
    for (const t of [0.5, 3, 9, tl.scenes[1]?.start ?? 12, 20]) { renderFrame(fx, { timeline: tl, cast: PRESET_CHARACTERS, title: story.title }, t); const d = fx.getImageData(0, 0, 1080, 1920).data; for (let i = 0; i < d.length; i += 7) h = Math.imul(h ^ d[i]!, 16777619) >>> 0; }
    return { hash: h.toString(16), png: f.toDataURL("image/png") };
  },
};
Object.assign(window, { api });
import { produceEpisode } from "@/engine/pipeline";
import { detectCapabilities } from "@/engine/export/encode";
Object.assign(api, {
  caps: detectCapabilities,
  async produce(seed: number, provider: "babble" | "kokoro", forcePath?: "webcodecs" | "ffmpeg") {
    const story = mockStory({ category: "everyday", language: "en", durationSec: 40, cast: PRESET_CHARACTERS, recent: [], seed });
    const notes = new Set<string>(), t0 = performance.now();
    const r = await produceEpisode({ story, cast: PRESET_CHARACTERS, title: story.title, seed, provider, forcePath, onProgress: (p) => notes.add(p.stage) });
    const bytes = new Uint8Array(await r.blob.arrayBuffer()); let s = ""; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { base64: btoa(s), report: r.report, path: r.path, stages: [...notes], ms: performance.now() - t0, dialogue: r.timeline.dialogue.map((d) => ({ start: d.audioStart, end: d.audioEnd })), duration: r.timeline.duration, thumb: r.thumbnail.size };
  },
});
