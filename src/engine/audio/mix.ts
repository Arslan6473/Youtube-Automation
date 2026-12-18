import type { Timeline } from "@/core/timeline";
import type { Sfx } from "@/core/vocab";
import { peakOf, type Pcm } from "./pcm";
import { synthMusic, synthSfx } from "./synth";

export type MixLevels = { voice: number; music: number; sfx: number };
export const DEFAULT_LEVELS: MixLevels = { voice: 1, music: 0.5, sfx: 0.7 };
export const MIX_RATE = 48000;

/** Music gain automation: full level in gaps, lowered while anyone speaks. Nearby lines share one dip to avoid pumping. */
export function duckingCurve(tl: Timeline, level: number, duck = 0.38): { at: number; gain: number }[] {
  const pts = [{ at: 0, gain: level }], merged: [number, number][] = [];
  for (const d of tl.dialogue) { const last = merged.at(-1); if (last && d.audioStart - last[1] < 0.6) last[1] = Math.max(last[1], d.audioEnd); else merged.push([d.audioStart, d.audioEnd]); }
  for (const [a, b] of merged) pts.push({ at: Math.max(0, a - 0.12), gain: level }, { at: a, gain: level * duck }, { at: b, gain: level * duck }, { at: b + 0.3, gain: level });
  const end = tl.duration;
  return [...pts.filter((p) => p.at < end - 0.6).sort((x, y) => x.at - y.at), { at: end - 0.6, gain: pts.at(-1)!.gain }, { at: end, gain: 0 }];
}

/** Renders the whole soundtrack offline to one stereo buffer exactly as long as the video. */
export async function mixAudio(tl: Timeline, voices: Record<string, Pcm>, seed: number, levels: MixLevels = DEFAULT_LEVELS): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.round(tl.duration * MIX_RATE), MIX_RATE);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.18;
  comp.connect(ctx.destination);
  const play = (p: Pcm, at: number, vol: number, pan = 0) => {
    if (!p.samples.length) return;
    const buf = ctx.createBuffer(1, p.samples.length, p.sampleRate); buf.copyToChannel(p.samples as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource(), g = ctx.createGain(), pn = ctx.createStereoPanner();
    src.buffer = buf; g.gain.value = vol; pn.pan.value = pan; src.connect(g).connect(pn).connect(comp); src.start(at);
  };
  for (const d of tl.dialogue) {
    const v = voices[d.id]; if (!v) continue;
    const scene = tl.scenes.find((s) => d.start >= s.start && d.start < s.end), x = scene?.actors.find((a) => a.character === d.character)?.segments.find((s) => d.start < s.end)?.fromX ?? 540;
    play(v, d.audioStart, levels.voice, Math.max(-0.35, Math.min(0.35, (x - 540) / 1000)));
  }
  const fx = new Map<Sfx, Float32Array>();
  for (const s of tl.sfx) { if (s.at >= tl.duration) continue; if (!fx.has(s.id)) fx.set(s.id, synthSfx(s.id, MIX_RATE)); play({ samples: fx.get(s.id)!, sampleRate: MIX_RATE }, s.at, s.volume * levels.sfx); }
  if (levels.music > 0) {
    const bed = synthMusic(tl.music, tl.duration, seed, MIX_RATE), buf = ctx.createBuffer(1, bed.length, MIX_RATE); buf.copyToChannel(bed as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = buf;
    for (const p of duckingCurve(tl, levels.music * 0.6)) { if (p.at === 0) g.gain.setValueAtTime(p.gain, 0); else g.gain.linearRampToValueAtTime(p.gain, p.at); }
    src.connect(g).connect(comp); src.start(0);
  }
  const out = await ctx.startRendering();
  const peak = Math.max(peakOf(out.getChannelData(0)), peakOf(out.getChannelData(1)));
  if (peak > 1e-4) for (let c = 0; c < 2; c++) { const d = out.getChannelData(c), k = 0.92 / peak; for (let i = 0; i < d.length; i++) d[i]! *= k; }
  return out;
}
