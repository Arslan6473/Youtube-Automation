import { describe, expect, it } from "vitest";
import { PRESET_CHARACTERS as CAST } from "@/core/characters";
import { MOCK_TEMPLATES } from "@/core/mock-stories";
import { beatId, type Story } from "@/core/story";
import { buildTimeline, dialogueAt, sceneAt, segmentAt, timeWords, type DialogueClip } from "@/core/timeline";
import { ACTIONS, EXPRESSIONS, VIDEO } from "@/core/vocab";
import { envelopeOf, mouthAt } from "@/engine/lipsync";
import { blend, blinkAt, FACES, poseFor, seedOf } from "@/engine/pose";
import { request } from "./helpers";

const stories = MOCK_TEMPLATES.map((f) => ({ ...f([CAST[0]!, CAST[1]!], request()), durationSec: 40 }) as Story);
const voiced = (s: Story, perLine: number) => Object.fromEntries(s.scenes.flatMap((x, si) => x.beats.flatMap((b, bi) => (b.text ? [[beatId(si, bi), perLine] as const] : []))));
const lines = (s: Story) => Object.keys(voiced(s, 1)).length;

describe("timeline", () => {
  it.each(stories.map((s) => [s.title, s] as const))("%s: scenes are contiguous and lines never overlap", (_, s) => {
    const tl = buildTimeline(s); expect(tl.fit).toBe("ok"); expect(tl.scenes[0]!.start).toBe(0);
    tl.scenes.slice(1).forEach((x, i) => expect(x.start).toBeCloseTo(tl.scenes[i]!.end, 6)); expect(Math.abs(tl.scenes.at(-1)!.end - tl.duration)).toBeLessThan(1 / VIDEO.fps);
    tl.dialogue.slice(1).forEach((d, i) => expect(d.audioStart).toBeGreaterThanOrEqual(tl.dialogue[i]!.audioEnd)); expect(tl.duration * VIDEO.fps).toBeCloseTo(Math.round(tl.duration * VIDEO.fps), 6);
  });
  it("uses measured audio lengths exactly", () => { const s = stories[0]!, tl = buildTimeline(s, voiced(s, 1.234)); for (const d of tl.dialogue) expect(d.audioEnd - d.audioStart).toBeCloseTo(1.234, 6); });
  it("leaves breaths so a quickly spoken script still reaches 30 s", () => { for (const s of stories) { const tl = buildTimeline(s, voiced(s, 22 / lines(s))); expect(tl.fit).toBe("ok"); expect(tl.duration).toBeGreaterThanOrEqual(30); expect(tl.duration).toBeLessThanOrEqual(40); } });
  it("reports scripts that cannot fit instead of padding or cutting them", () => { const s = stories[0]!; expect(buildTimeline(s, voiced(s, 0.2)).fit).toBe("short"); expect(buildTimeline(s, voiced(s, 8)).fit).toBe("long"); });
  it("gives every actor an animation for every instant of their scene", () => {
    for (const s of stories) for (const sc of buildTimeline(s).scenes) for (const a of sc.actors) { expect(a.segments[0]!.start).toBeCloseTo(sc.start, 6); expect(a.segments.at(-1)!.end).toBeCloseTo(sc.end, 6); a.segments.slice(1).forEach((g, i) => { expect(g.start).toBeCloseTo(a.segments[i]!.end, 6); expect(g.fromX).toBe(a.segments[i]!.toX); }); }
  });
  it("finds the scene, segment and line at a time", () => { const tl = buildTimeline(stories[0]!), d = tl.dialogue[2]!, t = (d.start + d.end) / 2; expect(dialogueAt(tl, t)).toBe(d); const sc = sceneAt(tl, t), seg = segmentAt(sc.actors.find((a) => a.character === d.character)!, t)!; expect(t >= seg.start && t < seg.end).toBe(true); expect(sceneAt(tl, 999)).toBe(tl.scenes.at(-1)); });
  it("times words in order across exactly the clip", () => { const w = timeWords("Hello there, my friend!", 2, 4); expect(w[0]!.start).toBe(2); expect(w.at(-1)!.end).toBe(4); w.slice(1).forEach((x, i) => expect(x.start).toBeCloseTo(w[i]!.end, 9)); });
});

describe("animation states", () => {
  it("gives finite values for every action and expression at any time", () => { for (const a of ACTIONS) for (const e of EXPRESSIONS) for (const t of [0, 0.05, 0.4, 1, 3.3, 20]) for (const [k, v] of Object.entries(poseFor(a, e, t, 3))) expect(Number.isFinite(v), `${a}/${e}/${k}@${t}`).toBe(true); });
  it("is deterministic, so preview and export match", () => expect(poseFor("dance", "happy", 1.7, 5)).toEqual(poseFor("dance", "happy", 1.7, 5)));
  it("makes every action move differently", () => expect(new Set(ACTIONS.map((a) => JSON.stringify([0.2, 0.5, 0.9].map((t) => poseFor(a, "neutral", t))))).size).toBe(ACTIONS.length));
  it("gives every expression its own face", () => expect(new Set(EXPRESSIONS.map((e) => JSON.stringify(FACES[e]))).size).toBe(EXPRESSIONS.length));
  it("blends from one pose to the other without overshoot", () => { const a = poseFor("idle", "sad", 0), b = poseFor("point", "angry", 1); expect(blend(a, b, 0)).toEqual(a); for (const k of Object.keys(b) as (keyof typeof b)[]) { expect(blend(a, b, 1)[k]).toBeCloseTo(b[k], 9); const m = blend(a, b, 0.5)[k]; expect(m).toBeGreaterThanOrEqual(Math.min(a[k], b[k]) - 1e-9); expect(m).toBeLessThanOrEqual(Math.max(a[k], b[k]) + 1e-9); } });
  it("blinks, but with eyes mostly open", () => { const v = Array.from({ length: 1000 }, (_, i) => blinkAt(i / 50, seedOf("bilal"))); expect(Math.min(...v)).toBeLessThan(0.3); expect(v.filter((x) => x === 1).length).toBeGreaterThan(900); });
});

describe("lip sync", () => {
  const clip = (text: string): DialogueClip => ({ id: "s0b0", character: "bilal", text, start: 0, end: 2, audioStart: 0.5, audioEnd: 1.5, words: timeWords(text, 0.5, 1.5) });
  const half = new Float32Array(24000).map((_, i) => (i < 12000 ? Math.sin(i * 0.2) * 0.5 : 0)), env = envelopeOf(half, 24000);
  it("opens for loud audio and shuts for silence in the same clip", () => { const c = clip("aaaaaaaa"); expect(mouthAt(c, env, 0.75).open).toBeGreaterThan(0.6); expect(mouthAt(c, env, 1.3).open).toBe(0); });
  it("is closed outside the clip", () => { const c = clip("hello"); expect(mouthAt(c, env, 0.49).open).toBe(0); expect(mouthAt(c, env, 1.5).open).toBe(0); });
  it("presses lips for m and rounds them for o", () => { expect(mouthAt(clip("mmmm"), env, 0.75).open).toBeLessThan(mouthAt(clip("aaaa"), env, 0.75).open / 3); expect(mouthAt(clip("oooo"), env, 0.75).wide).toBeLessThan(1); });
});
