import { estimateSpeechSec } from "@/core/story";
/** Synthetic speech: a buzz as long as each line would take to say, with `gapSec` of silence between lines. */
export function speechWithGaps(texts: string[], gapSec: number | number[] = 1.5, rate = 24000): Float32Array {
  const parts: number[] = [];
  texts.forEach((t, i) => {
    const n = Math.round(estimateSpeechSec(t) * rate);
    for (let k = 0; k < n; k++) parts.push(0.5 * Math.sin(k / 7) * (0.6 + 0.4 * Math.sin(k / 900)));
    const gap = Array.isArray(gapSec) ? gapSec[i] ?? 0 : gapSec; if (i < texts.length - 1) for (let k = 0; k < gap * rate; k++) parts.push(0);
  });
  return Float32Array.from([...new Array(2400).fill(0), ...parts, ...new Array(2400).fill(0)]);
}
