/** Text layout for captions and title cards, kept free of the canvas so it can be tested. */

/** Hebrew, Arabic and Urdu letters and presentation forms. Text containing them is laid out right to left. */
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
export const isRtl = (s: string) => RTL.test(s);

/** Fonts for drawn text. Urdu uses Noto Nastaliq Urdu, with Baloo 2 for any Latin letters or digits mixed in. */
export const textFont = (size: number, rtl: boolean) => (rtl ? `700 ${size}px "Noto Nastaliq Urdu", "Baloo 2", sans-serif` : `800 ${size}px "Baloo 2", sans-serif`);
/** Nastaliq climbs and falls far from its baseline, so its lines need more room. */
export const lineHeight = (size: number, rtl: boolean) => size * (rtl ? 1.6 : 1.02);

/** One line, or two lines of similar width when one would be wider than `max`. Words stay in reading order. */
export function balanceLines<T>(words: T[], width: (ws: T[]) => number, max: number): T[][] {
  if (width(words) <= max || words.length < 2) return [words];
  let best = 1, diff = Infinity;
  for (let i = 1; i < words.length; i++) { const d = Math.abs(width(words.slice(0, i)) - width(words.slice(i))); if (d < diff) { diff = d; best = i; } }
  return [words.slice(0, best), words.slice(best)];
}

/**
 * Left edge of each word for a line centred on x = 0. Left-to-right lines start at the left. Right-to-left lines put
 * the first word at the right edge and continue leftwards, except that consecutive words without right-to-left letters
 * (English, numbers, and punctuation between them, as in "iPhone 15 Pro") stay one left-to-right run, as bidi text does.
 */
export function placeWords(words: string[], widths: number[], space: number, rtl: boolean): number[] {
  const total = widths.reduce((a, w) => a + w, 0) + space * Math.max(0, widths.length - 1), out: number[] = [];
  if (!rtl) { let x = -total / 2; for (const w of widths) { out.push(x); x += w + space; } return out; }
  let right = total / 2;
  for (let i = 0; i < words.length;) {
    let j = i + 1; if (!isRtl(words[i]!)) while (j < words.length && !isRtl(words[j]!)) j++; // one unit: words i..j-1
    const unit = widths.slice(i, j), width = unit.reduce((a, w) => a + w, 0) + space * (unit.length - 1);
    let x = right - width; for (const w of unit) { out.push(x); x += w + space; }
    right -= width + space; i = j;
  }
  return out;
}

/** Greedy wrap of a title into lines no wider than `max` (a single long word keeps its own line). */
export function wrapWords(text: string, measure: (s: string) => number, max: number): string[] {
  const lines: string[] = [];
  for (const w of text.split(/\s+/).filter(Boolean)) { const last = lines.at(-1); if (last !== undefined && measure(`${last} ${w}`) < max) lines[lines.length - 1] = `${last} ${w}`; else lines.push(w); }
  return lines;
}
