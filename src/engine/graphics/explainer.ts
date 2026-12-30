/**
 * Motion graphics for explainer (tech) scenes: a dark navy backdrop with a drifting circuit grid, a heading, and icon
 * tiles, arrows and labels laid out per `graphic.layout`. Nothing here draws people. Everything is a pure function of
 * its arguments and uses only Canvas 2D, so it runs on the main thread and in an OffscreenCanvas worker alike.
 */
import type { Graphic } from "@/core/story";
import type { Accent, GraphicIcon, GraphicLayout } from "@/core/vocab";
import { isRtl, lineHeight, textFont, wrapWords } from "../text-layout";
import { iconPath } from "./icons";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Slot = { x: number; y: number; size: number };
type Palette = { base: string; light: string; deep: string };

const ACCENT: Record<Accent, Palette> = {
  blue: { base: "#3b82f6", light: "#93c5fd", deep: "#1e40af" },
  green: { base: "#22c55e", light: "#86efac", deep: "#166534" },
  orange: { base: "#f97316", light: "#fdba74", deep: "#c2410c" },
  pink: { base: "#ec4899", light: "#f9a8d4", deep: "#9d174d" },
  purple: { base: "#a855f7", light: "#d8b4fe", deep: "#6b21a8" },
  teal: { base: "#14b8a6", light: "#5eead4", deep: "#115e59" },
};
const HEADING_Y = 300;
const CX = 540, CY = 960; // middle of the drawing area (y 180–1480); tiles end by y 1430, clear of a two-line caption
const RING = { x: 540, y: 900 }; // centre of the cycle layout
const MAX_ICONS = 4;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const easeOut = (x: number) => 1 - (1 - clamp(x, 0, 1)) ** 3;
const easeOutBack = (x: number) => { const c = clamp(x, 0, 1) - 1; return 1 + 2.70158 * c ** 3 + 1.70158 * c ** 2; };
/** `#rrggbb` with an alpha channel. */
const alpha = (hex: string, a: number) => `${hex}${Math.round(clamp(a, 0, 1) * 255).toString(16).padStart(2, "0")}`;
const row = (y: number, size: number, m: number, gap: number): Slot[] => Array.from({ length: m }, (_, i) => ({ x: CX + (i - (m - 1) / 2) * gap, y, size }));

/**
 * Where the icon tiles of a layout sit in the 1080×1920 frame, for `n` icons (rows, for `list`), left-to-right order.
 * Right-to-left scenes mirror the x positions. At most four; tiles never overlap and stay inside y 180–1480.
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

// ---------------------------------------------------------------- text

type Fitted = { lines: string[]; size: number; rtl: boolean; lh: number; width: number };
/** Nastaliq swashes reach past a word's advance width, so right-to-left text is measured by its ink. */
const inkWidth = (ctx: Ctx, s: string, rtl: boolean) => { const m = ctx.measureText(s); return rtl ? Math.max(m.width, m.actualBoundingBoxLeft + m.actualBoundingBoxRight) : m.width; };
/** Wraps to at most `maxLines` lines no wider than `maxW`, shrinking the font until it fits. Leaves the font set. */
function fitText(ctx: Ctx, text: string, maxW: number, start: number, maxLines: number): Fitted {
  const rtl = isRtl(text);
  ctx.direction = rtl ? "rtl" : "ltr"; ctx.textBaseline = "middle";
  for (let size = start; ; size = Math.floor(size * 0.92)) {
    ctx.font = textFont(size, rtl);
    const measure = (s: string) => inkWidth(ctx, s, rtl), lines = wrapWords(text, measure, maxW), width = Math.max(0, ...lines.map(measure));
    if ((lines.length <= maxLines && width <= maxW) || size <= 22) return { lines, size, rtl, lh: lineHeight(size, rtl) * (rtl ? 0.9 : 1.05), width: Math.min(width, maxW) };
  }
}
/** Draws fitted lines centred vertically on `y`; `x` is the left, centre or right edge per `align`. */
function drawLines(ctx: Ctx, f: Fitted, x: number, y: number, align: CanvasTextAlign, color: string): void {
  ctx.font = textFont(f.size, f.rtl); ctx.direction = f.rtl ? "rtl" : "ltr"; ctx.textAlign = align; ctx.textBaseline = "middle";
  const squeeze = (s: string) => Math.min(1, f.width / Math.max(1, inkWidth(ctx, s, f.rtl)));
  f.lines.forEach((l, i) => {
    const ly = y + (i - (f.lines.length - 1) / 2) * f.lh + (f.rtl ? -f.size * 0.12 : f.size * 0.06); // Nastaliq sits low on its middle
    const k = squeeze(l); // a single word wider than the box is narrowed rather than drawn off the frame
    ctx.save(); ctx.translate(x, ly); ctx.scale(k, 1);
    ctx.fillStyle = "rgba(4,9,26,0.55)"; ctx.fillText(l, 0, f.size * 0.05);
    ctx.fillStyle = color; ctx.fillText(l, 0, 0);
    ctx.restore();
  });
}
type Box = { x: number; y: number; w: number; h: number };
type Placed = { f: Fitted; x: number; cy: number; align: CanvasTextAlign; pill: Box | null };
/**
 * Fits a label centred on `y`, or `null` when it is empty or missing. Nastaliq looks smaller than Baloo at the same
 * size, so Urdu labels keep the full size. With `pill`, `y` is instead the top of a dark backing sized to the ink.
 */
function placeLabel(ctx: Ctx, text: string | undefined, x: number, y: number, maxW: number, align: CanvasTextAlign, start: number, pill = false): Placed | null {
  if (!text?.trim()) return null;
  const f = fitText(ctx, text.trim(), maxW, start, 2);
  if (!pill) return { f, x, cy: y, align, pill: null };
  const mid = (i: number) => (i - (f.lines.length - 1) / 2) * f.lh + (f.rtl ? -f.size * 0.12 : f.size * 0.06), pad = 12;
  const top = Math.min(...f.lines.map((l, i) => mid(i) - ctx.measureText(l).actualBoundingBoxAscent)), bottom = Math.max(...f.lines.map((l, i) => mid(i) + ctx.measureText(l).actualBoundingBoxDescent));
  const w = f.width + 44, h = bottom - top + pad * 2;
  return { f, x, cy: y + pad - top, align, pill: { x: align === "center" ? x - w / 2 : align === "right" ? x - w + 22 : x - 22, y, w, h } };
}
/** Draws a placed label fading up into place, on its pill if it has one. */
function drawLabel(ctx: Ctx, l: Placed | null, p: number, a?: Palette): void {
  if (!l || p <= 0) return;
  ctx.save(); ctx.globalAlpha = easeOut(p); ctx.translate(0, 26 * (1 - easeOut(p)));
  if (l.pill) {
    const b = l.pill;
    ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, Math.min(28, b.h / 2)); ctx.fillStyle = "rgba(9,17,40,0.82)"; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = alpha(a?.light ?? "#ffffff", 0.45); ctx.stroke();
  }
  drawLines(ctx, l.f, l.x, l.cy, l.align, "#eef4ff");
  ctx.restore();
}
/** A label fading up into place, centred on `y`. Empty or missing labels draw nothing. */
function label(ctx: Ctx, text: string | undefined, x: number, y: number, maxW: number, align: CanvasTextAlign, p: number, start = 56): void {
  if (p > 0) drawLabel(ctx, placeLabel(ctx, text, x, y, maxW, align, start), p);
}
const f0 = (text: string, size: number) => (isRtl(text) ? Math.round(size * 0.86) : size);

// ---------------------------------------------------------------- pieces

const TRACES = (() => {
  // Deterministic circuit traces: a vertical run, a 45° jog and another vertical run, with a pad at each end.
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 14 }, (_, i) => {
    const x = 40 + ((i * 263) % 1000), y = rnd() * 1920, h1 = 90 + rnd() * 200, d = (rnd() < 0.5 ? -1 : 1) * (60 + rnd() * 90), h2 = 90 + rnd() * 220;
    return [[x, y], [x, y + h1], [x + d, y + h1 + Math.abs(d)], [x + d, y + h1 + Math.abs(d) + h2]] as [number, number][];
  });
})();

function background(ctx: Ctx, t: number, a: Palette): void {
  const g = ctx.createLinearGradient(0, 0, 0, 1920); g.addColorStop(0, "#0b1530"); g.addColorStop(1, "#152a5c");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
  const glow = ctx.createRadialGradient(CX, 900, 60, CX, 900, 820); glow.addColorStop(0, alpha(a.base, 0.16)); glow.addColorStop(1, alpha(a.base, 0));
  ctx.fillStyle = glow; ctx.fillRect(0, 0, 1080, 1920);
  // Grid drifting slowly up and to the left.
  const step = 90, ox = (t * 6) % step, oy = (t * 10) % step;
  ctx.save(); ctx.strokeStyle = "rgba(140,170,255,0.055)"; ctx.lineWidth = 2; ctx.beginPath();
  for (let x = -ox; x < 1080 + step; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, 1920); }
  for (let y = -oy; y < 1920 + step; y += step) { ctx.moveTo(0, y); ctx.lineTo(1080, y); }
  ctx.stroke();
  // Circuit traces drifting up, with a faint pulse running along each.
  const drift = (t * 14) % 1920;
  ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const shift of [-drift, 1920 - drift]) {
    TRACES.forEach((tr, i) => {
      if (tr[0]![1] + shift > 1980 || tr[3]![1] + shift < -60) return;
      ctx.strokeStyle = "rgba(120,160,255,0.10)"; ctx.beginPath(); tr.forEach(([x, y], j) => (j ? ctx.lineTo(x, y + shift) : ctx.moveTo(x, y + shift))); ctx.stroke();
      ctx.fillStyle = "rgba(120,160,255,0.16)";
      for (const [x, y] of [tr[0]!, tr[3]!]) { ctx.beginPath(); ctx.arc(x, y + shift, 7, 0, Math.PI * 2); ctx.fill(); }
      const [px, py] = along(tr, (t * 0.18 + i * 0.37) % 1);
      ctx.fillStyle = alpha(a.light, 0.35); ctx.beginPath(); ctx.arc(px, py + shift, 5, 0, Math.PI * 2); ctx.fill();
    });
  }
  ctx.restore();
}
/** The point a fraction `k` of the way along a polyline. */
function along(pts: [number, number][], k: number): [number, number] {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1])), total = lens.reduce((x, y) => x + y, 0);
  let d = k * total;
  for (let i = 0; i < lens.length; i++) { if (d <= lens[i]! || i === lens.length - 1) { const f = lens[i] ? clamp(d / lens[i]!, 0, 1) : 0; return [pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * f, pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * f]; } d -= lens[i]!; }
  return pts.at(-1)!;
}

/** An icon tile popping in (ease-out-back), then floating and glowing gently. */
function tile(ctx: Ctx, icon: GraphicIcon, s: Slot, a: Palette, p: number, local: number, k: number): void {
  if (p <= 0) return;
  const settle = clamp(p, 0, 1), float = Math.sin(local * 1.7 + k * 1.3) * 6 * settle, pulse = 0.5 + 0.5 * Math.sin(local * 2.2 + k);
  ctx.save();
  ctx.translate(s.x, s.y + float); ctx.scale(easeOutBack(p), easeOutBack(p)); ctx.globalAlpha = clamp(p * 3, 0, 1);
  const halo = ctx.createRadialGradient(0, 0, s.size * 0.3, 0, 0, s.size * 0.9);
  halo.addColorStop(0, alpha(a.base, 0.3 + 0.2 * pulse)); halo.addColorStop(1, alpha(a.base, 0));
  ctx.fillStyle = halo; ctx.fillRect(-s.size, -s.size, s.size * 2, s.size * 2);
  const h = s.size / 2, body = ctx.createLinearGradient(-h, -h, h, h);
  body.addColorStop(0, a.base); body.addColorStop(1, a.deep);
  ctx.beginPath(); ctx.roundRect(-h, -h, s.size, s.size, s.size * 0.24); ctx.fillStyle = body; ctx.fill();
  ctx.lineWidth = Math.max(2, s.size * 0.018); ctx.strokeStyle = alpha("#ffffff", 0.22 + 0.12 * pulse); ctx.stroke();
  const u = (s.size * 0.56) / 24;
  ctx.translate(-12 * u, -12 * u); ctx.scale(u, u);
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2; ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const path of iconPath(icon)) ctx.stroke(path);
  ctx.restore();
}

/** An arrowhead at (x, y) pointing along `angle`. */
function head(ctx: Ctx, x: number, y: number, angle: number, size: number): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  ctx.beginPath(); ctx.moveTo(size * 0.35, 0); ctx.lineTo(-size * 0.65, -size * 0.6); ctx.lineTo(-size * 0.65, size * 0.6); ctx.closePath(); ctx.fill();
  ctx.restore();
}
/** A straight arrow drawn on from its start, then a dot of "data" travelling along it. */
function arrow(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, a: Palette, p: number, local: number): void {
  if (p <= 0) return;
  const e = easeOut(p), x = x1 + (x2 - x1) * e, y = y1 + (y2 - y1) * e, ang = Math.atan2(y2 - y1, x2 - x1);
  ctx.save();
  ctx.strokeStyle = a.light; ctx.fillStyle = a.light; ctx.lineWidth = 9; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x - Math.cos(ang) * 14, y - Math.sin(ang) * 14); ctx.stroke();
  head(ctx, x, y, ang, 26);
  if (p >= 1) { const f = (local * 0.7) % 1; ctx.fillStyle = "#ffffff"; ctx.globalAlpha = Math.sin(f * Math.PI); ctx.beginPath(); ctx.arc(x1 + (x2 - x1) * f * 0.85, y1 + (y2 - y1) * f * 0.85, 8, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}
/** A curved arrow along a circle from angle `a1` to `a2` (in the direction of `dir`), drawn on. */
function arcArrow(ctx: Ctx, cx: number, cy: number, r: number, a1: number, a2: number, dir: 1 | -1, a: Palette, p: number): void {
  if (p <= 0) return;
  let span = (a2 - a1) * dir; while (span <= 0) span += Math.PI * 2;
  const end = a1 + dir * span * easeOut(p), tip = 14 / r;
  ctx.save(); ctx.strokeStyle = a.light; ctx.fillStyle = a.light; ctx.lineWidth = 9; ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(cx, cy, r, a1, end - dir * tip, dir < 0); ctx.stroke();
  head(ctx, cx + r * Math.cos(end), cy + r * Math.sin(end), end + (dir * Math.PI) / 2, 26);
  ctx.restore();
}

const grow = (b: Box, d: number): Box => ({ x: b.x - d, y: b.y - d, w: b.w + d * 2, h: b.h + d * 2 });
const inBox = (x: number, y: number, bs: Box[]) => bs.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
/** The part of the circle arc from angle `a1` towards `a2` (in direction `dir`) outside both ends' keep-out boxes. */
function arcSpan(cx: number, cy: number, r: number, a1: number, a2: number, dir: 1 | -1, from: Box[], to: Box[]): [number, number] | null {
  let span = (a2 - a1) * dir; while (span <= 0) span += Math.PI * 2;
  const at = (k: number) => [cx + r * Math.cos(a1 + dir * k), cy + r * Math.sin(a1 + dir * k)] as const;
  let s = 0, e = span;
  while (s < span && inBox(...at(s), from)) s += 0.01;
  while (e > s && inBox(...at(e), to)) e -= 0.01;
  return e - s < 0.2 ? null : [a1 + dir * s, a1 + dir * e];
}

/** The heading: at most two lines, its ink kept inside y 190–395 (shrinking if needed), with an accent underline. */
function heading(ctx: Ctx, text: string, a: Palette, p: number): void {
  const t = text.trim();
  if (!t || p <= 0) return;
  ctx.save(); ctx.globalAlpha = easeOut(p);
  let f: Fitted, top: number, bottom: number;
  for (let start = f0(t, 78); ; start = Math.floor(f.size * 0.92)) {
    // Ink extents around the block's centre. Tall Nastaliq letters (ک, ٹ) climb far above their line.
    f = fitText(ctx, t, 900, start, 2);
    const fit = f, mid = (i: number) => (i - (fit.lines.length - 1) / 2) * fit.lh + (fit.rtl ? -fit.size * 0.12 : fit.size * 0.06);
    top = Math.min(...f.lines.map((l, i) => mid(i) - ctx.measureText(l).actualBoundingBoxAscent));
    bottom = Math.max(...f.lines.map((l, i) => mid(i) + ctx.measureText(l).actualBoundingBoxDescent));
    if (bottom - top <= 205 || f.size <= 30) break;
  }
  const y0 = Math.max(190 - top, Math.min(HEADING_Y - (top + bottom) / 2, 395 - bottom)), dy = 30 * (1 - easeOut(p));
  drawLines(ctx, f, CX, y0 + dy, "center", "#ffffff");
  const under = y0 + dy + bottom + 14, w = Math.min(f.width, 420) * easeOut(p * 1.2 - 0.2);
  if (w > 0) { ctx.fillStyle = a.base; ctx.beginPath(); ctx.roundRect(CX - w / 2, under, w, 10, 5); ctx.fill(); }
  ctx.restore();
}

// ---------------------------------------------------------------- the scene

/**
 * Draws the whole frame of a graphic scene at scene-local time `local` (seconds) of `duration`. Elements enter one after
 * another over the first 40% of the scene, then idle (float, glow, travelling dots) so no frame is static. `t` is the
 * episode time, used for the backdrop's drift so it flows continuously across scenes.
 */
export function drawGraphicScene(ctx: Ctx, g: Graphic, local: number, duration: number, t: number): void {
  const a = ACCENT[g.accent] ?? ACCENT.blue, dur = Math.max(0.5, duration), entry = dur * 0.4, rtl = isRtl(g.heading) || g.labels.some(isRtl);
  const len = Math.min(0.7, entry * 0.45);
  /** Entry progress (0–1) of element `k` of `m`: staggered at most 0.55 s apart, all started within the entry window. */
  const at = (k: number, m: number) => clamp((local - (0.05 + k * (m > 1 ? Math.min(0.55, Math.max(0, entry - len - 0.05) / (m - 1)) : 0))) / len, 0, 1);
  const icons = g.icons.slice(0, MAX_ICONS), labels = g.labels;
  const mirror = (s: Slot): Slot => (rtl ? { ...s, x: 1080 - s.x } : s);
  ctx.save();
  background(ctx, t, a);
  const bigText = g.layout === "stat" && !g.stat?.trim();
  if (!bigText) heading(ctx, g.heading, a, at(0, 1));

  if (g.layout === "hero") {
    const slots = graphicSlots("hero", icons.length).map(mirror), m = slots.length + 1, big = slots[0]!;
    const p = at(1, m);
    if (p > 0) { // ripples and orbiting dots around the main tile
      ctx.save(); ctx.globalAlpha = easeOut(p);
      for (let i = 0; i < 2; i++) { const f = (local * 0.45 + i / 2) % 1; ctx.strokeStyle = alpha(a.light, 0.45 * (1 - f)); ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(big.x, big.y, big.size * (0.62 + 0.4 * f), 0, Math.PI * 2); ctx.stroke(); }
      for (let i = 0; i < 3; i++) { const ang = local * 0.9 + (i * 2 * Math.PI) / 3; ctx.fillStyle = i ? a.light : "#ffffff"; ctx.beginPath(); ctx.arc(big.x + Math.cos(ang) * big.size * 0.78, big.y + Math.sin(ang) * big.size * 0.66, 10 + 3 * i, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    slots.forEach((s, i) => tile(ctx, icons[i]!, s, a, at(i + 1, m), local, i));
    label(ctx, labels[0], big.x, big.y + big.size / 2 + (slots.length > 1 ? 70 : 90), 860, "center", at(1, m), slots.length > 1 ? 58 : 68);
    slots.slice(1).forEach((s, i) => label(ctx, labels[i + 1], s.x, s.y + s.size / 2 + 50, 260, "center", at(i + 2, m), 44));
  } else if (g.layout === "steps") {
    const slots = graphicSlots("steps", icons.length).map(mirror), m = slots.length * 2 - 1;
    slots.forEach((s, i) => {
      const next = slots[i + 1];
      if (next) arrow(ctx, s.x, s.y + s.size / 2 + 16, next.x, next.y - next.size / 2 - 16, a, at(i * 2 + 1, m), local);
      tile(ctx, icons[i]!, s, a, at(i * 2, m), local, i);
      const gap = s.size / 2 + 44, x = rtl ? s.x - gap : s.x + gap;
      label(ctx, labels[i], x, s.y, rtl ? x - 70 : 1010 - x, rtl ? "right" : "left", at(i * 2, m), slots.length > 3 ? 52 : 64);
      badge(ctx, String(i + 1), s.x + (rtl ? 1 : -1) * s.size * 0.46, s.y - s.size * 0.46, s.size * 0.17, a, at(i * 2, m));
    });
  } else if (g.layout === "compare") {
    const slots = graphicSlots("compare", icons.length).map(mirror), m = slots.length + 1;
    slots.forEach((s, i) => { tile(ctx, icons[i]!, s, a, at(i, m), local, i); label(ctx, labels[i], s.x, s.y + s.size / 2 + 58, s.size + 150, "center", at(i, m), i < 2 ? 58 : 48); });
    if (slots.length > 1) {
      const p = at(m - 1, m), l = slots[0]!, r = slots[1]!, y = l.y;
      if (p > 0) {
        ctx.save(); ctx.globalAlpha = easeOut(p); ctx.strokeStyle = alpha("#ffffff", 0.14); ctx.lineWidth = 4; ctx.setLineDash([14, 14]);
        ctx.beginPath(); ctx.moveTo(CX, y - 190); ctx.lineTo(CX, y + 190); ctx.stroke(); ctx.restore();
        const s = easeOutBack(p) * (1 + 0.04 * Math.sin(local * 3));
        ctx.save(); ctx.translate((l.x + r.x) / 2, y); ctx.scale(s, s); ctx.globalAlpha = clamp(p * 3, 0, 1);
        ctx.beginPath(); ctx.arc(0, 0, 64, 0, Math.PI * 2); ctx.fillStyle = "#ffd60a"; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = "#0b1530"; ctx.stroke();
        ctx.font = textFont(54, false); ctx.direction = "ltr"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#0b1530"; ctx.fillText("VS", 0, 4);
        ctx.restore();
      }
    }
  } else if (g.layout === "cycle") {
    const slots = graphicSlots("cycle", icons.length).map(mirror), n = slots.length, m = n * 2;
    const r = n === 2 ? 270 : n === 1 ? 210 : 300, dir: 1 | -1 = rtl ? -1 : 1;
    ctx.save(); ctx.globalAlpha = 0.5 * easeOut(at(0, m)); ctx.strokeStyle = alpha(a.light, 0.25); ctx.lineWidth = 4; ctx.setLineDash([6, 18]);
    ctx.beginPath(); ctx.arc(RING.x, RING.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    const ang = (s: Slot) => Math.atan2(s.y - RING.y, s.x - RING.x);
    const placed = slots.map((s, i) => placeLabel(ctx, labels[i], s.x, n === 1 ? RING.y + r + 28 : s.y + s.size / 2 + 12, n === 1 ? 700 : 280, "center", 48, true));
    // Arrows start and stop where they leave a tile or its label, so no arrowhead hides under a label.
    const keepOut = slots.map((s, i): Box[] => [{ x: s.x - s.size / 2 - 16, y: s.y - s.size / 2 - 22, w: s.size + 32, h: s.size + 44 }, ...(placed[i]?.pill ? [grow(placed[i]!.pill!, 10)] : [])]);
    slots.forEach((s, i) => {
      if (n === 1) { arcArrow(ctx, RING.x, RING.y, r, -Math.PI / 2 + 0.4, -Math.PI / 2 - 0.4, dir, a, at(1, m)); return; }
      const next = (i + 1) % n, span = arcSpan(RING.x, RING.y, r, ang(s), ang(slots[next]!), dir, keepOut[i]!, keepOut[next]!);
      if (span) arcArrow(ctx, RING.x, RING.y, r, span[0], span[1], dir, a, at(i * 2 + 1, m));
    });
    slots.forEach((s, i) => { tile(ctx, icons[i]!, s, a, at(i * 2, m), local, i); drawLabel(ctx, placed[i]!, at(i * 2, m), a); });
  } else if (g.layout === "stat") {
    const slots = graphicSlots("stat", icons.length), m = slots.length + 2, main = slots[0]!;
    tile(ctx, icons[0]!, main, a, at(0, m), local, 0);
    const p = at(1, m), count = clamp((local - (entry * 0.25)) / Math.max(0.4, entry * 0.75), 0, 1);
    const text = bigText ? g.heading.trim() : g.stat!.trim(), y = 900;
    if (p > 0 && text) {
      ctx.save(); ctx.globalAlpha = easeOut(p);
      const f = fitText(ctx, text, 900, bigText ? f0(text, 140) : f0(text, 230), 2), beat = 1 + 0.015 * Math.sin(local * 2.4);
      const glow = ctx.createRadialGradient(CX, y, 20, CX, y, 460); glow.addColorStop(0, alpha(a.base, 0.32)); glow.addColorStop(1, alpha(a.base, 0));
      ctx.fillStyle = glow; ctx.fillRect(CX - 460, y - 460, 920, 920);
      ctx.translate(CX, y); ctx.scale(easeOutBack(p) * beat, easeOutBack(p) * beat);
      drawLines(ctx, bigText ? f : { ...f, lines: [countUp(text, easeOut(count))] }, 0, 0, "center", "#ffffff");
      ctx.restore();
      const below = y + (f.lines.length * f.lh) / 2 + (bigText ? 40 : 30);
      ctx.save(); ctx.fillStyle = a.base; ctx.globalAlpha = easeOut(p); const w = 200 * easeOut(count); ctx.beginPath(); ctx.roundRect(CX - w / 2, below, w, 10, 5); ctx.fill(); ctx.restore();
      label(ctx, labels[0], CX, below + (isRtl(labels[0] ?? "") ? 110 : 80), 880, "center", at(2, m), 60);
    }
    slots.slice(1).forEach((s, i) => tile(ctx, icons[i + 1]!, mirror(s), a, at(2, m), local, i + 1));
  } else {
    const rows = clamp(Math.max(icons.length, labels.filter((l) => l?.trim()).length), 1, MAX_ICONS);
    const slots = graphicSlots("list", rows).map(mirror), m = rows * 2;
    slots.forEach((s, i) => {
      const p = at(i * 2, m), tick = at(i * 2 + 1, m);
      if (p <= 0) return;
      const slide = (rtl ? 1 : -1) * 60 * (1 - easeOut(p)), h = s.size + 30;
      ctx.save(); ctx.globalAlpha = easeOut(p); ctx.translate(slide, 0);
      ctx.beginPath(); ctx.roundRect(90, s.y - h / 2, 900, h, 28); ctx.fillStyle = alpha("#ffffff", 0.06 + 0.04 * tick); ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = alpha(tick >= 1 ? a.light : "#ffffff", tick >= 1 ? 0.35 : 0.1); ctx.stroke();
      ctx.restore();
      const icon = icons[i];
      if (icon) tile(ctx, icon, { ...s, x: s.x + slide, size: s.size * 0.82 }, a, p, local, i);
      else { ctx.save(); ctx.globalAlpha = easeOut(p); ctx.fillStyle = a.base; ctx.beginPath(); ctx.arc(s.x + slide, s.y, 22, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
      const checkX = rtl ? 175 : 905, start = s.x + (rtl ? -1 : 1) * (s.size * 0.41 + 36);
      label(ctx, labels[i], start + slide, s.y, rtl ? start - (checkX + 60) : checkX - 60 - start, rtl ? "right" : "left", p, rows > 3 ? 52 : 60);
      check(ctx, checkX, s.y, 40, a, tick);
    });
  }
  ctx.restore();
}

/** A small numbered circle on a step tile's corner. */
function badge(ctx: Ctx, text: string, x: number, y: number, r: number, a: Palette, p: number): void {
  if (p <= 0) return;
  ctx.save(); ctx.translate(x, y); ctx.scale(easeOutBack(p), easeOutBack(p)); ctx.globalAlpha = clamp(p * 3, 0, 1);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = "#ffffff"; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = a.deep; ctx.stroke();
  ctx.font = textFont(Math.round(r * 1.25), false); ctx.direction = "ltr"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = a.deep; ctx.fillText(text, 0, r * 0.08);
  ctx.restore();
}

/** A check circle: an outline until `p` starts, then it fills and the tick draws on. */
function check(ctx: Ctx, x: number, y: number, r: number, a: Palette, p: number): void {
  ctx.save(); ctx.translate(x, y);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.lineWidth = 5; ctx.strokeStyle = alpha("#ffffff", 0.35); ctx.stroke();
  if (p > 0) {
    const s = easeOutBack(Math.min(1, p * 1.6));
    ctx.save(); ctx.scale(s, s); ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = a.base; ctx.fill(); ctx.restore();
    const p0: [number, number] = [-r * 0.42, r * 0.02], p1: [number, number] = [-r * 0.1, r * 0.34], p2: [number, number] = [r * 0.46, -r * 0.3];
    const draw = p * 1.4 - 0.3, [tx, ty] = along([p0, p1, p2], easeOut(clamp(draw, 0, 1)));
    if (draw > 0) { // the tick draws on: down to the corner, then up
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]);
      if (tx > p1[0]) ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(tx, ty); ctx.stroke();
    }
  }
  ctx.restore();
}
