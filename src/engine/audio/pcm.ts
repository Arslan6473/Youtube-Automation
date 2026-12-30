import type { Language } from "@/core/vocab";
/**
 * Mono PCM passed between voice providers and the mixer.
 * `spokenAs` is set when a voice spoke another language than asked, such as Hindi for an Urdu line.
 * `unsure` marks a line cut from a batch with a small margin: fine for this render, but not kept as a saved take.
 */
export type Pcm = { samples: Float32Array; sampleRate: number; spokenAs?: Language; unsure?: boolean };

export const durationOf = (p: Pcm) => p.samples.length / p.sampleRate;

/** Cuts leading and trailing silence, which otherwise desynchronises captions and slows the banter. */
export function trimSilence(p: Pcm, threshold = 0.012, padSec = 0.03): Pcm {
  const { samples: s, sampleRate } = p;
  let a = 0, b = s.length - 1;
  while (a < s.length && Math.abs(s[a]!) < threshold) a++;
  while (b > a && Math.abs(s[b]!) < threshold) b--;
  if (a >= s.length) return { samples: new Float32Array(0), sampleRate };
  const pad = Math.round(padSec * sampleRate);
  return { samples: s.slice(Math.max(0, a - pad), Math.min(s.length, b + pad)), sampleRate };
}

export function peakOf(s: Float32Array): number { let m = 0; for (const v of s) { const a = Math.abs(v); if (a > m) m = a; } return m; }

export function normalize(p: Pcm, target = 0.85): Pcm {
  const peak = peakOf(p.samples);
  if (peak < 1e-4) return p;
  return { samples: p.samples.map((v) => (v * target) / peak), sampleRate: p.sampleRate };
}

/** How much a finished take is sped up for an episode `tempo` (Gemini voices and saved takes): a gentle share of it. */
export const tempoRatio = (tempo: number) => 1 + (tempo - 1) * 0.6;

/** Resamples so playback at the original rate sounds `ratio` times higher. Duration shrinks by the same ratio. */
export function repitch(p: Pcm, ratio: number): Pcm {
  if (Math.abs(ratio - 1) < 0.005) return p;
  const n = Math.floor(p.samples.length / ratio), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i * ratio, a = Math.floor(x), f = x - a; out[i] = p.samples[a]! * (1 - f) + (p.samples[a + 1] ?? 0) * f; }
  return { samples: out, sampleRate: p.sampleRate };
}

export function encodeWav(p: Pcm): ArrayBuffer {
  const n = p.samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, p.sampleRate, true); v.setUint32(28, p.sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, p.samples[i]!)) * 32767, true);
  return buf;
}

export async function decodeAudio(bytes: ArrayBuffer): Promise<Pcm> {
  const ctx = new OfflineAudioContext(1, 1, 48000), buf = await ctx.decodeAudioData(bytes);
  const samples = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) samples[i]! += d[i]! / buf.numberOfChannels; }
  return { samples, sampleRate: buf.sampleRate };
}
