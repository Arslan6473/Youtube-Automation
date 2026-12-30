import { estimateSpeechSec } from "@/core/story";
import { durationOf, trimSilence, type Pcm } from "./pcm";

const FRAME_SEC = 0.01;
export type SplitOptions = { /** Shortest pause that can separate two lines. */ minGapSec?: number; /** The (n)th-longest other pause must be shorter than this share of the shortest chosen one. */ clearness?: number };

/**
 * Cuts one recording of several lines, read with long pauses between them, back into the lines. Finds the
 * `texts.length - 1` longest silent gaps and cuts in their middle. Returns null when that cannot be done with
 * confidence: too few gaps, a pause inside a line nearly as long as a pause between lines, a piece far shorter or
 * longer than its text would take to say, or a piece whose share of the recording is far from its text's share of the
 * letters (a cut in the wrong place). The caller then voices those lines one by one. `sure` is false when the cut passed
 * but with a small margin: the pieces may be used for this render but should not be kept.
 */
export function splitOnSilences(p: Pcm, texts: string[], o: SplitOptions = {}): { parts: Pcm[]; sure: boolean } | null {
  const n = texts.length, minGap = o.minGapSec ?? 0.5, clearness = o.clearness ?? 0.75;
  if (!n || !p.samples.length) return null;
  // Each line's expected share of the recording: its letters, plus a few for the start and end every line has.
  const letters = texts.map((t) => [...t.replace(/[\s\p{P}]/gu, "")].length + 5), allLetters = letters.reduce((a, b) => a + b, 0);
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
  const shortest = chosen.at(-1), runnerUp = byLength[n - 1], margin = shortest && runnerUp ? (runnerUp.end - runnerUp.start) / (shortest.end - shortest.start) : 0;
  if (margin >= clearness) return null; // a pause inside a line is about as long as one between lines
  const cuts = chosen.map((g) => Math.round(((g.start + g.end) / 2) * frame)).sort((a, b) => a - b), edges = [0, ...cuts, p.samples.length];
  const parts = texts.map((_, i) => trimSilence({ samples: p.samples.slice(edges[i]!, edges[i + 1]!), sampleRate: p.sampleRate }));
  const total = parts.reduce((a, x) => a + durationOf(x), 0); let sure = margin < 0.5;
  for (let i = 0; i < n; i++) {
    const d = durationOf(parts[i]!), want = estimateSpeechSec(texts[i]!), share = d / total / (letters[i]! / allLetters);
    if (d < want * 0.4 || d > want * 2.5 + 0.3) return null;
    if (n > 1 && (share < 0.5 || share > 2)) return null;
    if (n > 1 && (share < 0.6 || share > 1.67)) sure = false;
  }
  return { parts, sure };
}

/**
 * The fallback when `splitOnSilences` is not confident: cuts at the quietest moment near where each line should end by
 * its share of the letters, so a batch read without clear pauses is still used instead of voicing every line again
 * (which would spend a request per line of a 10-a-day quota). The pieces are always marked not sure, so they are used
 * for this render but never kept. Returns null only when the recording's length is implausible for the text, or when
 * no cut can be placed between voiced frames.
 */
export function forceSplit(p: Pcm, texts: string[]): { parts: Pcm[]; sure: false } | null {
  const n = texts.length;
  if (!n || !p.samples.length) return null;
  const frame = Math.max(1, Math.round(p.sampleRate * FRAME_SEC)), frames = Math.floor(p.samples.length / frame), rms = new Float32Array(frames);
  for (let f = 0; f < frames; f++) { let s = 0; for (let i = f * frame; i < (f + 1) * frame; i++) s += p.samples[i]! ** 2; rms[f] = Math.sqrt(s / frame); }
  const sorted = [...rms].sort((a, b) => a - b), threshold = Math.max(0.004, (sorted[Math.floor(frames * 0.95)] ?? 0) * 0.06);
  let first = 0; while (first < frames && rms[first]! < threshold) first++;
  let last = frames - 1; while (last > first && rms[last]! < threshold) last--;
  const voicedSec = (last - first + 1) * FRAME_SEC, wantSec = texts.reduce((a, t) => a + estimateSpeechSec(t), 0);
  if (voicedSec < wantSec * 0.4 || voicedSec > wantSec * 2.5 + 2) return null;
  // Energy smoothed over 150 ms, so a cut lands in a pause between words rather than inside a short dip.
  const half = 7, smooth = new Float32Array(frames);
  for (let f = 0; f < frames; f++) { let s = 0, c = 0; for (let k = Math.max(0, f - half); k <= Math.min(frames - 1, f + half); k++) { s += rms[k]!; c++; } smooth[f] = s / c; }
  const letters = texts.map((t) => [...t.replace(/[\s\p{P}]/gu, "")].length + 5), all = letters.reduce((a, b) => a + b, 0), span = last - first, window = Math.max(5, Math.round((span / n) * 0.35));
  const cuts: number[] = []; let acc = 0, prev = first;
  for (let i = 0; i < n - 1; i++) {
    acc += letters[i]!; const want = first + Math.round((acc / all) * span), lo = Math.max(prev + 10, want - window), hi = Math.min(last - 10 * (n - 1 - i), want + window);
    if (lo > hi) return null;
    let best = lo; for (let f = lo; f <= hi; f++) if (smooth[f]! < smooth[best]!) best = f;
    cuts.push(best); prev = best;
  }
  const edges = [0, ...cuts.map((f) => f * frame), p.samples.length];
  return { parts: texts.map((_, i) => trimSilence({ samples: p.samples.slice(edges[i]!, edges[i + 1]!), sampleRate: p.sampleRate })), sure: false };
}
