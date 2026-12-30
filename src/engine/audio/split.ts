import { estimateSpeechSec } from "@/core/story";
import { durationOf, trimSilence, type Pcm } from "./pcm";

const FRAME_SEC = 0.01;
export type SplitOptions = { /** Shortest pause that can separate two lines. */ minGapSec?: number; /** The (n)th-longest other pause must be shorter than this share of the shortest chosen one. */ clearness?: number };

/**
 * Cuts one recording of several lines, read with long pauses between them, back into the lines. Finds the
 * `texts.length - 1` longest silent gaps and cuts in their middle. Returns null when that cannot be done with
 * confidence: too few gaps, a pause inside a line nearly as long as a pause between lines, or a piece far shorter or
 * longer than its text would take to say. The caller then voices those lines one by one.
 */
export function splitOnSilences(p: Pcm, texts: string[], o: SplitOptions = {}): Pcm[] | null {
  const n = texts.length, minGap = o.minGapSec ?? 0.5, clearness = o.clearness ?? 0.75;
  if (!n || !p.samples.length) return null;
  const frame = Math.max(1, Math.round(p.sampleRate * FRAME_SEC)), frames = Math.floor(p.samples.length / frame), rms = new Float32Array(frames);
  for (let f = 0; f < frames; f++) { let s = 0; for (let i = f * frame; i < (f + 1) * frame; i++) s += p.samples[i]! ** 2; rms[f] = Math.sqrt(s / frame); }
  const sorted = [...rms].sort((a, b) => a - b), loud = sorted[Math.floor(frames * 0.95)] ?? 0, threshold = Math.max(0.004, loud * 0.06);
  // Silent runs strictly inside the recording (leading and trailing silence is not a gap between lines).
  const gaps: { start: number; end: number }[] = [];
  let first = 0; while (first < frames && rms[first]! < threshold) first++;
  let last = frames - 1; while (last > first && rms[last]! < threshold) last--;
  for (let f = first; f <= last;) {
    if (rms[f]! >= threshold) { f++; continue; }
    const start = f; while (f <= last && rms[f]! < threshold) f++;
    if ((f - start) * FRAME_SEC >= minGap) gaps.push({ start, end: f });
  }
  if (gaps.length < n - 1) return null;
  const byLength = [...gaps].sort((a, b) => (b.end - b.start) - (a.end - a.start)), chosen = byLength.slice(0, n - 1);
  const shortest = chosen.at(-1), runnerUp = byLength[n - 1];
  if (shortest && runnerUp && (runnerUp.end - runnerUp.start) >= clearness * (shortest.end - shortest.start)) return null; // ambiguous
  const cuts = chosen.map((g) => Math.round(((g.start + g.end) / 2) * frame)).sort((a, b) => a - b), edges = [0, ...cuts, p.samples.length];
  const parts = texts.map((_, i) => trimSilence({ samples: p.samples.slice(edges[i]!, edges[i + 1]!), sampleRate: p.sampleRate }));
  for (let i = 0; i < n; i++) { const d = durationOf(parts[i]!), want = estimateSpeechSec(texts[i]!); if (d < want * 0.3 || d > want * 3 + 0.5) return null; }
  return parts;
}
