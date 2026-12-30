/**
 * Where everything in an explainer motion graphic goes: icon tiles, the heading, labels and the stat text. Pure: text is
 * sized through a `Measure` function, so the layout can be tested without a canvas, and computed once per scene.
 */
import type { Graphic } from "@/core/story";
import type { GraphicLayout } from "@/core/vocab";
import { isRtl, lineHeight, wrapWords } from "../text-layout";

export type Slot = { x: number; y: number; size: number };
export type Box = { x: number; y: number; w: number; h: number };
/** Ink metrics of `text` in the caption font at `size`, measured around the text's middle baseline. */
export type Measure = (text: string, size: number, rtl: boolean) => { w: number; ascent: number; descent: number };
/** Lines fitted to a box. `top` and `bottom` are the ink extents relative to the block's centre line. */
export type Fitted = { lines: string[]; widths: number[]; size: number; rtl: boolean; lh: number; width: number; top: number; bottom: number };
export type Placed = { f: Fitted; x: number; cy: number; align: CanvasTextAlign; box: Box; pill: boolean };
export type SceneLayout = {
  rtl: boolean;
  /** Icon tiles in drawing order, already mirrored for right-to-left scenes. */
  slots: Slot[];
  heading: Placed | null;
  /** y of the heading's underline. */
  underline: number;
  /** One per slot (per row for `list`); `null` where the label is missing or empty. */
  labels: (Placed | null)[];
  /** `stat`: the big number, or the heading when there is no stat. */
  big: Placed | null;
  /** `stat`: y of the bar under the big text. */
  bar: number;
};

export const MAX_ICONS = 4;
/** Everything stays above this: a two-line caption reaches up to about y 1440. */
export const LOW = 1430;
/** Tiles float this far up and down while idle. */
export const FLOAT = 6;
const CX = 540, CY = 960, RING = { x: 540, y: 900 }, MIN_SIZE = 22;
export const RING_CENTRE = RING;
export const ringRadius = (n: number) => (n === 2 ? 270 : n === 1 ? 210 : 300);

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const row = (y: number, size: number, m: number, gap: number): Slot[] => Array.from({ length: m }, (_, i) => ({ x: CX + (i - (m - 1) / 2) * gap, y, size }));
/** Nastaliq looks smaller than Baloo at the same size, but headings and big text in Urdu read better a little smaller. */
const f0 = (text: string, size: number) => (isRtl(text) ? Math.round(size * 0.86) : size);
export const tileBox = (s: Slot, margin = FLOAT): Box => ({ x: s.x - s.size / 2 - margin, y: s.y - s.size / 2 - margin, w: s.size + margin * 2, h: s.size + margin * 2 });

/**
 * Where the icon tiles of a layout sit in the 1080×1920 frame, for `n` icons (rows, for `list`), left-to-right order.
 * Right-to-left scenes mirror the x positions. At most four; tiles never overlap and stay inside y 180–1430.
 */
export function graphicSlots(layout: GraphicLayout, count: number): Slot[] {
  const n = clamp(Math.floor(count) || 1, 1, MAX_ICONS);
  switch (layout) {
    case "hero":
      return n === 1 ? [{ x: CX, y: 820, size: 400 }] : [{ x: CX, y: 740, size: 340 }, ...row(1200, 150, n - 1, 290)];
    case "steps": {
      const gap = n > 1 ? Math.min(350, 780 / (n - 1)) : 0, size = n > 1 ? Math.min(220, gap * 0.62) : 240;
      return Array.from({ length: n }, (_, i) => ({ x: 250, y: 940 + (i - (n - 1) / 2) * gap, size }));
    }
    case "compare":
      if (n === 1) return [{ x: CX, y: 880, size: 320 }];
      if (n === 2) return [{ x: 280, y: 880, size: 300 }, { x: 800, y: 880, size: 300 }];
      return [{ x: 280, y: 760, size: 260 }, { x: 800, y: 760, size: 260 }, ...(n === 3 ? [{ x: CX, y: 1200, size: 190 }] : [{ x: 280, y: 1200, size: 190 }, { x: 800, y: 1200, size: 190 }])];
    case "cycle":
      if (n === 1) return [{ x: CX, y: RING.y, size: 300 }];
      if (n === 2) return [{ x: 270, y: RING.y, size: 240 }, { x: 810, y: RING.y, size: 240 }];
      return Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return { x: RING.x + 300 * Math.cos(a), y: RING.y + 300 * Math.sin(a), size: 210 }; });
    case "stat":
      return [{ x: CX, y: 600, size: 220 }, ...row(1290, 130, n - 1, 230)];
    case "list": {
      const gap = n > 1 ? Math.min(240, 840 / (n - 1)) : 0, size = n > 1 ? Math.min(170, gap * 0.7) : 170;
      return Array.from({ length: n }, (_, i) => ({ x: 200, y: CY + (i - (n - 1) / 2) * gap, size }));
    }
  }
}

/** The stat with its first number counted up to `p` (0–1) of its value, keeping decimals, commas and the words around it. */
export function countUp(stat: string, p: number): string {
  const m = /\d[\d,]*(?:\.\d+)?/.exec(stat);
  if (!m || p >= 1) return stat;
  const raw = m[0], value = Number(raw.replace(/,/g, "")), decimals = raw.split(".")[1]?.length ?? 0, k = clamp(p, 0, 1);
  const n = raw.includes(",") ? (value * k).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : (value * k).toFixed(decimals);
  return stat.slice(0, m.index) + n + stat.slice(m.index + raw.length);
}

/** Where a line's middle sits relative to the block's centre. Nastaliq sits low on its middle, so it is lifted. */
export const lineOffset = (f: Pick<Fitted, "lines" | "lh" | "size" | "rtl">, i: number) => (i - (f.lines.length - 1) / 2) * f.lh + (f.rtl ? -f.size * 0.12 : f.size * 0.06);

/**
 * Fits text into at most `maxLines` lines no wider than `maxW` whose ink is at most `maxH` tall, shrinking the font
 * until it fits. Where height is short this shrinks a line rather than wrapping it. At the smallest size the extra
 * lines are joined into the last one (it is then narrowed when drawn), so the line limit always holds.
 */
export function fitText(measure: Measure, text: string, maxW: number, start: number, maxLines: number, maxH = Infinity): Fitted {
  const rtl = isRtl(text);
  for (let size = Math.max(MIN_SIZE, start); ; size = Math.max(MIN_SIZE, Math.floor(size * 0.92))) {
    const floor = size <= MIN_SIZE;
    let lines = wrapWords(text, (s) => measure(s, size, rtl).w, maxW);
    if (floor && lines.length > maxLines) lines = [...lines.slice(0, maxLines - 1), lines.slice(maxLines - 1).join(" ")];
    const ms = lines.map((l) => measure(l, size, rtl)), lh = lineHeight(size, rtl) * (rtl ? 1 : 1.05), shape = { lines, lh, size, rtl };
    const top = Math.min(...ms.map((m, i) => lineOffset(shape, i) - m.ascent)), bottom = Math.max(...ms.map((m, i) => lineOffset(shape, i) + m.descent));
    const widths = ms.map((m) => m.w), width = Math.max(0, ...widths);
    if (floor || (lines.length <= maxLines && width <= maxW && bottom - top <= maxH)) return { lines, widths, size, rtl, lh, width: Math.min(width, maxW), top, bottom };
  }
}

/** A text's box: centre x and align, max width, font size to start from, and the band [top, bottom] its ink must stay in. */
type Spot = { x: number; align: CanvasTextAlign; maxW: number; start: number; top: number; bottom: number; anchor: "top" | "middle"; pill?: boolean; maxLines?: number };
const PILL_X = 22, PILL_Y = 12;
/** The widest a centred text at `x` may be and stay inside x 60–1020. */
const centred = (x: number, w: number) => Math.min(w, 2 * Math.min(x - 60, 1020 - x));

/**
 * Fits and places one text in its spot, or `null` when it is missing or blank (so nothing, never "undefined", is drawn).
 * `anchor: "top"` hangs it from the band's top; `"middle"` centres it in the band. With `pill`, the box includes a dark
 * backing around the ink.
 */
export function placeText(measure: Measure, text: string | null | undefined, s: Spot): Placed | null {
  const t = typeof text === "string" ? text.trim() : "";
  if (!t) return null;
  const px = s.pill ? PILL_X : 0, py = s.pill ? PILL_Y : 0;
  const f = fitText(measure, t, s.maxW - px * 2, s.start, s.maxLines ?? 2, s.bottom - s.top - py * 2);
  const top = f.top - py, bottom = f.bottom + py, cy = s.anchor === "top" ? s.top - top : (s.top + s.bottom) / 2 - (top + bottom) / 2;
  const left = s.align === "center" ? s.x - f.width / 2 - px : s.align === "right" ? s.x - f.width - px : s.x - px;
  return { f, x: s.x, cy, align: s.align, box: { x: left, y: cy + top, w: f.width + px * 2, h: bottom - top }, pill: !!s.pill };
}

/** Every box of a scene that must not overlap another: tiles (with their float) and placed texts. */
export function sceneBoxes(l: SceneLayout): { tiles: Box[]; texts: Box[] } {
  return { tiles: l.slots.map((s) => tileBox(s)), texts: [l.heading, l.big, ...l.labels].filter((p): p is Placed => !!p).map((p) => p.box) };
}

/**
 * The whole static layout of a graphic scene: tiles, heading, labels and stat text, each fitted inside its own band so
 * nothing passes y 1430 or covers a tile. Only labels that exist are placed; icons past four are ignored.
 */
export function layoutGraphic(g: Graphic, measure: Measure): SceneLayout {
  const rtl = isRtl(g.heading) || g.labels.some(isRtl), labels = g.labels, icons = g.icons.slice(0, MAX_ICONS);
  const mirror = (s: Slot): Slot => (rtl ? { ...s, x: 1080 - s.x } : s);
  const place = (text: string | undefined, s: Spot) => placeText(measure, text, s);
  const under = (s: Slot, gap: number, bottom: number, maxW: number, start: number, pill = false): Spot => ({ x: s.x, align: "center", maxW: centred(s.x, maxW), start, top: s.y + s.size / 2 + FLOAT + gap, bottom, anchor: "top", pill });
  const bigText = g.layout === "stat" && !g.stat?.trim();
  const heading = bigText ? null : place(g.heading, { x: CX, align: "center", maxW: 900, start: f0(g.heading, 78), top: 190, bottom: 395, anchor: "middle" });
  const out: SceneLayout = { rtl, slots: [], heading, underline: heading ? heading.box.y + heading.box.h + 14 : 0, labels: [], big: null, bar: 0 };

  if (g.layout === "hero") {
    const slots = graphicSlots("hero", icons.length).map(mirror), big = slots[0]!, smallTop = slots[1] ? slots[1].y - slots[1].size / 2 - FLOAT : LOW + 16;
    out.slots = slots;
    out.labels = [place(labels[0], under(big, 24, smallTop - 16, 860, slots.length > 1 ? 58 : 68)), ...slots.slice(1).map((s, i) => place(labels[i + 1], under(s, 12, LOW, 270, 44)))];
  } else if (g.layout === "steps") {
    const slots = graphicSlots("steps", icons.length).map(mirror), gap = slots.length > 1 ? slots[1]!.y - slots[0]!.y : 400, h = Math.min(200, gap - 24);
    out.slots = slots;
    out.labels = slots.map((s, i) => {
      const x = rtl ? s.x - s.size / 2 - 44 : s.x + s.size / 2 + 44;
      return place(labels[i], { x, align: rtl ? "right" : "left", maxW: rtl ? x - 70 : 1010 - x, start: slots.length > 3 ? 52 : 64, top: s.y - h / 2, bottom: Math.min(LOW, s.y + h / 2), anchor: "middle" });
    });
  } else if (g.layout === "compare") {
    const slots = graphicSlots("compare", icons.length).map(mirror), lowerTop = slots[2] ? slots[2].y - slots[2].size / 2 - FLOAT : LOW + 14;
    out.slots = slots;
    out.labels = slots.map((s, i) => place(labels[i], under(s, 16, i < 2 ? lowerTop - 14 : LOW, s.size + 150, i < 2 ? 58 : 48)));
  } else if (g.layout === "cycle") {
    const slots = graphicSlots("cycle", icons.length).map(mirror), n = slots.length, r = ringRadius(n);
    out.slots = slots;
    out.labels = slots.map((s, i) => {
      if (n === 1) return place(labels[0], { ...under(s, 0, LOW, 700, 48, true), top: RING.y + r + 28 });
      // Labels hang under their tile; the top one stays inside the ring. With four tiles the side labels keep to one
      // short line, so the arrows down to the bottom tile still have room to show.
      if (n === 4 && Math.abs(s.y - RING.y) < 1) { const spot = under(s, 8, 0, 280, 48, true); return place(labels[i], { ...spot, bottom: spot.top + 92, maxLines: 1 }); }
      return place(labels[i], under(s, 8, s.y < RING.y - 1 ? RING.y + 40 : LOW, 280, 48, true));
    });
  } else if (g.layout === "stat") {
    const slots = graphicSlots("stat", icons.length).map(mirror), main = slots[0]!;
    out.slots = slots;
    const text = bigText ? g.heading : g.stat!, top = main.y + main.size / 2 + FLOAT + 24;
    out.big = place(text, { x: CX, align: "center", maxW: 900, start: bigText ? f0(text, 140) : f0(text, 230), top, bottom: top + 300, anchor: "middle", maxLines: bigText ? 2 : 1 });
    out.bar = (out.big ? out.big.box.y + out.big.box.h + out.big.f.size * 0.05 : top + 150) + 26; // below the text and its drop shadow
    const rowTop = slots[1] ? slots[1].y - slots[1].size / 2 - FLOAT - 16 : LOW;
    out.labels = [place(labels[0], { x: CX, align: "center", maxW: 880, start: 60, top: out.bar + 10 + 26, bottom: rowTop, anchor: "top" }), ...slots.slice(1).map(() => null)];
  } else {
    const rows = clamp(Math.max(icons.length, labels.filter((l) => l?.trim()).length), 1, MAX_ICONS), slots = graphicSlots("list", rows).map(mirror);
    out.slots = slots;
    out.labels = slots.map((s, i) => {
      const checkX = rtl ? 175 : 905, start = s.x + (rtl ? -1 : 1) * (s.size * 0.41 + 36), h = s.size + 14;
      return place(labels[i], { x: start, align: rtl ? "right" : "left", maxW: rtl ? start - (checkX + 60) : checkX - 60 - start, start: rows > 3 ? 52 : 60, top: s.y - h / 2, bottom: s.y + h / 2, anchor: "middle" });
    });
  }
  return out;
}
