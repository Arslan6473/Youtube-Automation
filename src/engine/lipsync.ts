import type { DialogueClip } from "@/core/timeline";

/** Loudness per 1/100 s, normalised to 0..1 against the clip's own peak. */
export type Envelope = { rate: number; data: Float32Array };
const RATE = 100;

export function envelopeOf(samples: Float32Array, sampleRate: number): Envelope {
  const hop = Math.round(sampleRate / RATE), n = Math.max(1, Math.ceil(samples.length / hop)), data = new Float32Array(n);
  let peak = 1e-4;
  for (let i = 0; i < n; i++) {
    let sum = 0; const a = i * hop, b = Math.min(samples.length, a + hop);
    for (let j = a; j < b; j++) sum += samples[j]! * samples[j]!;
    data[i] = Math.sqrt(sum / Math.max(1, b - a)); peak = Math.max(peak, data[i]!);
  }
  for (let i = 0; i < n; i++) data[i] = Math.min(1, data[i]! / (peak * 0.72));
  return { rate: RATE, data };
}

export type Mouth = { open: number; wide: number };
const CLOSED = new Set("mbpمبپमबपभफ"), ROUND = new Set("ouwqوुूोौउऊओऔ"), WIDE = new Set("eiyیेैिीइईएऐ"), OPEN = new Set("aआअाا");

/** Mouth shape at time `t`: openness follows the real waveform, width follows the letters being spoken. */
export function mouthAt(clip: DialogueClip, env: Envelope | undefined, t: number): Mouth {
  if (t < clip.audioStart || t >= clip.audioEnd) return { open: 0, wide: 1 };
  const word = clip.words.find((w) => t >= w.start && t < w.end);
  const letters = [...(word?.text.toLowerCase() ?? "")].filter((c) => /[\p{L}\p{M}]/u.test(c));
  const ch = word && letters.length ? letters[Math.min(letters.length - 1, Math.floor(((t - word.start) / (word.end - word.start)) * letters.length))]! : "";
  let level: number;
  if (env) {
    const i = (t - clip.audioStart) * env.rate, a = Math.floor(i);
    level = ((env.data[a - 1] ?? 0) + (env.data[a] ?? 0) * 2 + (env.data[a + 1] ?? 0)) / 4;
  } else level = 0.45 + 0.4 * Math.abs(Math.sin(t * 17));
  let open = level < 0.06 ? 0 : 0.14 + level * 0.8, wide = 1;
  if (CLOSED.has(ch)) open *= 0.2; else if (ROUND.has(ch)) wide = 0.6; else if (WIDE.has(ch)) { wide = 1.22; open *= 0.72; } else if (OPEN.has(ch)) { open *= 1.15; wide = 1.05; }
  return { open: Math.min(1, open), wide };
}
