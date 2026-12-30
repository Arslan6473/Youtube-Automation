import { describe, expect, it } from "vitest";
import { BUILT_KINDS, isBuilt, orderForChannel, pickChannel } from "@/core/channels";
import { characterInputSchema, PRESET_CHARACTERS } from "@/core/characters";
import { MOCK_TEMPLATES } from "@/core/mock-stories";
import { fullDescription, normalizeMetadata } from "@/core/metadata";
import { isMissingColumn, isMissingTable } from "@/core/setup";
import { isTimeZone, localDate, nextSlot, zonedToUtc } from "@/core/schedule";
import { canTransition, EPISODE_STATUSES } from "@/core/status";
import type { Story } from "@/core/story";
import { buildTimeline } from "@/core/timeline";
import { MUSIC_MOODS, SFX } from "@/core/vocab";
import { duckingCurve } from "@/engine/audio/mix";
import { durationOf, encodeWav, normalize, peakOf, repitch, trimSilence } from "@/engine/audio/pcm";
import { synthMusic, synthSfx } from "@/engine/audio/synth";
import { request } from "./helpers";

describe("characters", () => {
  it("presets are valid, unique and visually distinct", () => { for (const c of PRESET_CHARACTERS) expect(characterInputSchema.safeParse(c).error).toBeUndefined(); expect(new Set(PRESET_CHARACTERS.map((c) => c.slug)).size).toBe(PRESET_CHARACTERS.length); expect(new Set(PRESET_CHARACTERS.map((c) => JSON.stringify(c.appearance))).size).toBe(PRESET_CHARACTERS.length); expect(new Set(PRESET_CHARACTERS.map((c) => JSON.stringify(c.voice))).size).toBe(PRESET_CHARACTERS.length); });
  it("rejects markup in colours, which end up inside SVG", () => { const c = structuredClone(PRESET_CHARACTERS[0]!); (c.appearance as Record<string, unknown>).skinColor = '"/><script>'; expect(characterInputSchema.safeParse(c).success).toBe(false); });
});

describe("channels", () => {
  it("spots a database that has not had the channels upgrade", () => {
    expect(isMissingTable({ code: "PGRST205", message: "Could not find the table 'public.channels' in the schema cache" }, "channels")).toBe(true);
    expect(isMissingTable({ code: "42P01", message: 'relation "public.channels" does not exist' }, "channels")).toBe(true);
    expect(isMissingTable({ message: 'relation "channels" does not exist' }, "channels")).toBe(true);
    expect(isMissingTable({ code: "PGRST205", message: "Could not find the table 'public.channel_stats' in the schema cache" }, "channels")).toBe(false);
    expect(isMissingTable({ code: "42501", message: "permission denied for table channels" }, "channels")).toBe(false);
    expect(isMissingTable(null)).toBe(false); expect(isMissingTable(new Error("fetch failed"))).toBe(false);
  });
  it("tries a channel's own AI providers first, then the shared ones, each by priority", () => {
    const row = (id: string, channel_id: string | null, priority: number, enabled = true, created_at = "2026-12-30T00:00:00Z") => ({ id, channel_id, priority, enabled, created_at });
    const rows = [row("shared-1", null, 10), row("other", "ch2", 1), row("own-2", "ch1", 30), row("shared-off", null, 5, false), row("own-1", "ch1", 40, true, "2026-12-29T00:00:00Z"), row("own-1b", "ch1", 30, true, "2026-12-31T00:00:00Z"), row("own-off", "ch1", 1, false), row("shared-2", null, 20)];
    expect(orderForChannel(rows, "ch1").map((r) => r.id)).toEqual(["own-2", "own-1b", "own-1", "shared-1", "shared-2"]);
    expect(orderForChannel(rows, "ch2").map((r) => r.id)).toEqual(["other", "shared-1", "shared-2"]);
    expect(orderForChannel(rows, "ch3").map((r) => r.id)).toEqual(["shared-1", "shared-2"]);
    expect(orderForChannel(rows, null).map((r) => r.id)).toEqual(["shared-1", "shared-2"]);
    // The voice key may fall back to a switched-off provider, but only after every switched-on one.
    expect(orderForChannel(rows, "ch1", { keepDisabled: true }).map((r) => r.id)).toEqual(["own-2", "own-1b", "own-1", "shared-1", "shared-2", "own-off", "shared-off"]);
    expect(orderForChannel([], "ch1")).toEqual([]);
  });
  it("only comedy and tech make daily videos so far", () => { expect(BUILT_KINDS).toEqual(["comedy", "tech"]); expect(isBuilt("comedy")).toBe(true); expect(isBuilt("tech")).toBe(true); for (const k of ["city", "trending", "nope"]) expect(isBuilt(k)).toBe(false); });
  it("spots a database that has not had the per-channel AI keys upgrade", () => {
    expect(isMissingColumn({ code: "42703", message: "column ai_providers.channel_id does not exist" }, "channel_id")).toBe(true);
    expect(isMissingColumn({ code: "PGRST204", message: "Could not find the 'channel_id' column of 'ai_providers' in the schema cache" }, "channel_id")).toBe(true);
    expect(isMissingColumn({ message: 'column "channel_id" does not exist' }, "channel_id")).toBe(true);
    expect(isMissingColumn({ code: "42703", message: "column ai_providers.other does not exist" }, "channel_id")).toBe(false);
    expect(isMissingColumn({ code: "42501", message: "permission denied for table ai_providers" }, "channel_id")).toBe(false);
    expect(isMissingColumn(null, "channel_id")).toBe(false);
  });
  it("picks the wanted channel, else the first", () => { const list = [{ id: "a" }, { id: "b" }]; expect(pickChannel(list, "b")!.id).toBe("b"); expect(pickChannel(list, "zz")!.id).toBe("a"); expect(pickChannel(list, undefined)!.id).toBe("a"); expect(pickChannel([], "a")).toBeNull(); });
});

describe("YouTube metadata", () => {
  const m = normalizeMetadata({ title: `<b>${"very long title ".repeat(12)}`, description: "a <i>b</i>", tags: ["cat", "CAT", "a,b", ...Array.from({ length: 80 }, (_, i) => `long tag number ${i}`)], hashtags: ["Shorts", "#Shorts", "##two words", "#"] });
  it("fits YouTube's limits", () => { expect([...m.title].length).toBeLessThanOrEqual(100); expect(m.title + m.description).not.toMatch(/[<>]/); expect(m.tags.reduce((n, t) => n + t.length + 3, 0)).toBeLessThanOrEqual(500); expect(m.tags.filter((t) => t.toLowerCase() === "cat")).toHaveLength(1); });
  it("cleans hashtags", () => { expect(m.hashtags).toEqual(["#Shorts", "#twowords"]); expect(fullDescription(m)).toMatch(/\n\n#Shorts #twowords$/); });
  it("never returns an empty title", () => expect(normalizeMetadata({ title: "<>", description: "", tags: [], hashtags: [] }).title).not.toBe(""));
});

describe("schedule", () => {
  it("converts wall-clock time, with and without daylight saving", () => { expect(zonedToUtc("2026-12-17", "18:00", "Asia/Karachi").toISOString()).toBe("2026-12-17T13:00:00.000Z"); expect(zonedToUtc("2026-07-01", "18:00", "America/New_York").toISOString()).toBe("2026-07-01T22:00:00.000Z"); expect(zonedToUtc("2026-12-01", "18:00", "America/New_York").toISOString()).toBe("2026-12-01T23:00:00.000Z"); });
  it("uses the local calendar day as the key", () => expect(localDate(new Date("2026-12-17T20:00:00Z"), "Asia/Karachi")).toBe("2026-12-18"));
  it("picks today while there is time to render, otherwise tomorrow", () => { expect(nextSlot(new Date("2026-12-17T01:00:00Z"), "18:00", "Asia/Karachi").date).toBe("2026-12-17"); expect(nextSlot(new Date("2026-12-17T12:30:00Z"), "18:00", "Asia/Karachi").date).toBe("2026-12-18"); });
  it("gives one slot per day across a year, including clock changes", () => { const seen = new Set<string>(); for (let i = 0; i < 365; i++) seen.add(nextSlot(new Date(Date.UTC(2026, 0, 1 + i, 1)), "18:00", "Europe/London").date); expect(seen.size).toBe(365); });
  it("validates time zones", () => { expect(isTimeZone("Asia/Karachi")).toBe(true); expect(isTimeZone("Mars/Base")).toBe(false); });
});

describe("episode status", () => {
  it("never leaves published, so nothing is uploaded twice", () => { for (const s of EPISODE_STATUSES) expect(canTransition("published", s)).toBe(false); });
  it("cannot skip rendering or approval", () => { expect(canTransition("ready_to_render", "uploading")).toBe(false); expect(canTransition("rendering", "published")).toBe(false); expect(canTransition("rejected", "uploading")).toBe(false); });
});

describe("audio", () => {
  const tone = (sec: number, gain = 0.5) => new Float32Array(sec * 24000).map((_, i) => Math.sin(i * 0.1) * gain);
  it("trims silence, levels loudness and changes pitch predictably", () => {
    const s = new Float32Array(72000); s.set(tone(1), 24000); expect(durationOf(trimSilence({ samples: s, sampleRate: 24000 }))).toBeCloseTo(1.06, 1); expect(trimSilence({ samples: new Float32Array(500), sampleRate: 24000 }).samples).toHaveLength(0);
    expect(peakOf(normalize({ samples: tone(1, 0.1), sampleRate: 24000 }).samples)).toBeCloseTo(0.85, 2); expect(durationOf(repitch({ samples: tone(1), sampleRate: 24000 }, 1.25))).toBeCloseTo(0.8, 3);
  });
  it("writes a valid WAV header", () => { const v = new DataView(encodeWav({ samples: tone(1), sampleRate: 24000 })); expect(v.byteLength).toBe(48044); expect(v.getUint32(24, true)).toBe(24000); expect(v.getUint32(40, true)).toBe(48000); });
  it("lowers music under speech and fades it out", () => {
    const tl = buildTimeline({ ...MOCK_TEMPLATES[0]!([PRESET_CHARACTERS[0]!, PRESET_CHARACTERS[1]!], request()), durationSec: 40 } as Story), c = duckingCurve(tl, 1); c.slice(1).forEach((p, i) => expect(p.at).toBeGreaterThanOrEqual(c[i]!.at)); expect(c.at(-1)).toEqual({ at: tl.duration, gain: 0 });
    const at = (t: number) => { const i = c.findIndex((p) => p.at > t), a = c[i - 1]!, b = c[i]!; return a.gain + ((b.gain - a.gain) * (t - a.at)) / (b.at - a.at); }; for (const d of tl.dialogue) if (d.audioEnd < tl.duration - 1) expect(at((d.audioStart + d.audioEnd) / 2)).toBeLessThan(0.5);
  });
  it("synthesises every effect and mood audibly without clipping", () => { for (const id of SFX) { const p = peakOf(synthSfx(id, 16000)); expect(p, id).toBeGreaterThan(0.05); expect(p, id).toBeLessThanOrEqual(1.5); } for (const m of MUSIC_MOODS) { const s = synthMusic(m, 4, 1, 16000); expect(s).toHaveLength(64000); expect(s.every(Number.isFinite)).toBe(true); expect(peakOf(s), m).toBeGreaterThan(0.02); } });
});
