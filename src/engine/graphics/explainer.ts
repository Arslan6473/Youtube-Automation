/**
 * Motion graphics for explainer (tech) scenes: a dark navy backdrop with a drifting circuit grid, a heading, and icon
 * tiles, arrows and labels laid out per `graphic.layout` (see ./layout). Nothing here draws people. Everything is a pure
 * function of its arguments and uses only Canvas 2D, so it runs on the main thread and in an OffscreenCanvas worker.
 */
import type { Graphic } from "@/core/story";
import type { Accent, GraphicIcon } from "@/core/vocab";
import { textFont } from "../text-layout";
import { iconPath } from "./icons";
import { countUp, layoutGraphic, lineOffset, LOW, MAX_ICONS, RING_CENTRE as RING, ringRadius, tileBox, type Box, type Fitted, type Measure, type Placed, type SceneLayout, type Slot } from "./layout";

export { countUp, graphicSlots } from "./layout";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Palette = { base: string; light: string; deep: string };

const ACCENT: Record<Accent, Palette> = {
  blue: { base: "#3b82f6", light: "#93c5fd", deep: "#1e40af" },
  green: { base: "#22c55e", light: "#86efac", deep: "#166534" },
  orange: { base: "#f97316", light: "#fdba74", deep: "#c2410c" },
  pink: { base: "#ec4899", light: "#f9a8d4", deep: "#9d174d" },
  purple: { base: "#a855f7", light: "#d8b4fe", deep: "#6b21a8" },
  teal: { base: "#14b8a6", light: "#5eead4", deep: "#115e59" },
};
const CX = 540;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const easeOut = (x: number) => 1 - (1 - clamp(x, 0, 1)) ** 3;
const easeOutBack = (x: number) => { const c = clamp(x, 0, 1) - 1; return 1 + 2.70158 * c ** 3 + 1.70158 * c ** 2; };
/** `#rrggbb` with an alpha channel. */
const alpha = (hex: string, a: number) => `${hex}${Math.round(clamp(a, 0, 1) * 255).toString(16).padStart(2, "0")}`;

// ---------------------------------------------------------------- text

/** Fonts are final once every face has loaded; until then measurements are not cached. */
const fontsSettled = () => { const f = (globalThis as { fonts?: FontFaceSet }).fonts ?? globalThis.document?.fonts; return !f || f.status === "loaded"; };
const metrics = new Map<string, { w: number; ascent: number; descent: number }>();
/** Measures with the canvas, caching per text and size. Nastaliq swashes reach past the advance width, so RTL text is measured by its ink. */
const canvasMeasure = (ctx: Ctx): Measure => (text, size, rtl) => {
  const key = `${size}|${rtl ? 1 : 0}|${text}`, hit = metrics.get(key);
  if (hit) return hit;
  ctx.save(); ctx.font = textFont(size, rtl); ctx.direction = rtl ? "rtl" : "ltr"; ctx.textBaseline = "middle";
  const m = ctx.measureText(text); ctx.restore();
  const out = { w: rtl ? Math.max(m.width, m.actualBoundingBoxLeft + m.actualBoundingBoxRight) : m.width, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent };
  if (fontsSettled()) { if (metrics.size > 5000) metrics.clear(); metrics.set(key, out); }
  return out;
};
const layouts = new WeakMap<Graphic, SceneLayout>();
/** The scene's layout, computed once per graphic (text is measured only on the first frame). */
function sceneLayout(ctx: Ctx, g: Graphic): SceneLayout {
  let l = layouts.get(g);
  if (!l) { l = layoutGraphic(g, canvasMeasure(ctx)); if (fontsSettled()) layouts.set(g, l); }
  return l;
}

/** Draws fitted lines centred vertically on `y`; `x` is the left, centre or right edge per `align`. */
function drawLines(ctx: Ctx, f: Fitted, x: number, y: number, align: CanvasTextAlign, color: string, lines = f.lines): void {
  ctx.font = textFont(f.size, f.rtl); ctx.direction = f.rtl ? "rtl" : "ltr"; ctx.textAlign = align; ctx.textBaseline = "middle";
  lines.forEach((l, i) => {
    const w = lines === f.lines ? f.widths[i]! : ctx.measureText(l).width, k = Math.min(1, f.width / Math.max(1, w)); // a word wider than the box is narrowed, never drawn off the frame
    ctx.save(); ctx.translate(x, y + lineOffset(f, i)); ctx.scale(k, 1);
    ctx.fillStyle = "rgba(4,9,26,0.55)"; ctx.fillText(l, 0, f.size * 0.05);
    ctx.fillStyle = color; ctx.fillText(l, 0, 0);
    ctx.restore();
  });
}
/** Draws a placed text fading up into place, on its pill if it has one. */
function drawLabel(ctx: Ctx, l: Placed | null | undefined, p: number, a: Palette, color = "#eef4ff"): void {
  if (!l || p <= 0) return;
  // Fades up from a little lower, but never lower than the caption-safe line.
  ctx.save(); ctx.globalAlpha = easeOut(p); ctx.translate(0, Math.min(26 * (1 - easeOut(p)), Math.max(0, LOW - (l.box.y + l.box.h))));
  if (l.pill) {
    const b = l.box;
    ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, Math.min(28, b.h / 2)); ctx.fillStyle = "rgba(9,17,40,0.82)"; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = alpha(a.light, 0.45); ctx.stroke();
  }
  drawLines(ctx, l.f, l.x, l.cy, l.align, color);
  ctx.restore();
}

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
function tile(ctx: Ctx, icon: GraphicIcon | undefined, s: Slot, a: Palette, p: number, local: number, k: number): void {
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
  if (icon) for (const path of iconPath(icon)) ctx.stroke(path);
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

/** The heading with an accent underline growing under it. */
function heading(ctx: Ctx, l: SceneLayout, a: Palette, p: number): void {
  if (!l.heading || p <= 0) return;
  drawLabel(ctx, l.heading, p, a, "#ffffff");
  const w = Math.min(l.heading.f.width, 420) * easeOut(p * 1.2 - 0.2), dy = 26 * (1 - easeOut(p));
  if (w > 0) { ctx.save(); ctx.globalAlpha = easeOut(p); ctx.fillStyle = a.base; ctx.beginPath(); ctx.roundRect(CX - w / 2, l.underline + dy, w, 10, 5); ctx.fill(); ctx.restore(); }
}

// ---------------------------------------------------------------- the scene

/**
 * Draws the whole frame of a graphic scene at scene-local time `local` (seconds) of `duration`. Elements enter one after
 * another over the first 40% of the scene, then idle (float, glow, travelling dots) so no frame is static. `t` is the
 * episode time, used for the backdrop's drift so it flows continuously across scenes.
 */
export function drawGraphicScene(ctx: Ctx, g: Graphic, local: number, duration: number, t: number): void {
  const a = ACCENT[g.accent] ?? ACCENT.blue, dur = Math.max(0.5, duration), entry = dur * 0.4, L = sceneLayout(ctx, g), rtl = L.rtl;
  const len = Math.min(0.7, entry * 0.45);
  /** Entry progress (0–1) of element `k` of `m`: staggered at most 0.55 s apart, all started within the entry window. */
  const at = (k: number, m: number) => clamp((local - (0.05 + k * (m > 1 ? Math.min(0.55, Math.max(0, entry - len - 0.05) / (m - 1)) : 0))) / len, 0, 1);
  const icons = g.icons.slice(0, MAX_ICONS), slots = L.slots, labels = L.labels;
  ctx.save();
  background(ctx, t, a);
  heading(ctx, L, a, at(0, 1));

  if (g.layout === "hero") {
    const m = slots.length + 1, big = slots[0]!, p = at(1, m);
    if (p > 0) { // ripples and orbiting dots around the main tile
      ctx.save(); ctx.globalAlpha = easeOut(p);
      for (let i = 0; i < 2; i++) { const f = (local * 0.45 + i / 2) % 1; ctx.strokeStyle = alpha(a.light, 0.45 * (1 - f)); ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(big.x, big.y, big.size * (0.62 + 0.4 * f), 0, Math.PI * 2); ctx.stroke(); }
      for (let i = 0; i < 3; i++) { const ang = local * 0.9 + (i * 2 * Math.PI) / 3; ctx.fillStyle = i ? a.light : "#ffffff"; ctx.beginPath(); ctx.arc(big.x + Math.cos(ang) * big.size * 0.78, big.y + Math.sin(ang) * big.size * 0.66, 10 + 3 * i, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    slots.forEach((s, i) => { tile(ctx, icons[i], s, a, at(i + 1, m), local, i); drawLabel(ctx, labels[i], at(i + 1, m), a); });
  } else if (g.layout === "steps") {
    const m = slots.length * 2 - 1;
    slots.forEach((s, i) => {
      const next = slots[i + 1];
      if (next) arrow(ctx, s.x, s.y + s.size / 2 + 16, next.x, next.y - next.size / 2 - 16, a, at(i * 2 + 1, m), local);
      tile(ctx, icons[i], s, a, at(i * 2, m), local, i);
      drawLabel(ctx, labels[i], at(i * 2, m), a);
      badge(ctx, String(i + 1), s.x + (rtl ? 1 : -1) * s.size * 0.46, s.y - s.size * 0.46, s.size * 0.17, a, at(i * 2, m));
    });
  } else if (g.layout === "compare") {
    const m = slots.length + 1;
    slots.forEach((s, i) => { tile(ctx, icons[i], s, a, at(i, m), local, i); drawLabel(ctx, labels[i], at(i, m), a); });
    if (slots.length > 1) {
      const p = at(m - 1, m), l = slots[0]!, r = slots[1]!, y = l.y;
      if (p > 0) {
        ctx.save(); ctx.globalAlpha = easeOut(p); ctx.strokeStyle = alpha("#ffffff", 0.14); ctx.lineWidth = 4; ctx.setLineDash([14, 14]);
        ctx.beginPath(); ctx.moveTo(CX, y - 190); ctx.lineTo(CX, y + 150); ctx.stroke(); ctx.restore();
        const s = easeOutBack(p) * (1 + 0.04 * Math.sin(local * 3));
        ctx.save(); ctx.translate((l.x + r.x) / 2, y); ctx.scale(s, s); ctx.globalAlpha = clamp(p * 3, 0, 1);
        ctx.beginPath(); ctx.arc(0, 0, 64, 0, Math.PI * 2); ctx.fillStyle = "#ffd60a"; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = "#0b1530"; ctx.stroke();
        ctx.font = textFont(54, false); ctx.direction = "ltr"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#0b1530"; ctx.fillText("VS", 0, 4);
        ctx.restore();
      }
    }
  } else if (g.layout === "cycle") {
    const n = slots.length, m = n * 2, r = ringRadius(n), dir: 1 | -1 = rtl ? -1 : 1;
    ctx.save(); ctx.globalAlpha = 0.5 * easeOut(at(0, m)); ctx.strokeStyle = alpha(a.light, 0.25); ctx.lineWidth = 4; ctx.setLineDash([6, 18]);
    ctx.beginPath(); ctx.arc(RING.x, RING.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    const ang = (s: Slot) => Math.atan2(s.y - RING.y, s.x - RING.x);
    // Arrows start and stop where they leave a tile or its label, so no arrowhead hides under a label.
    const keepOut = slots.map((s, i): Box[] => [tileBox(s, 16), ...(labels[i] ? [grow(labels[i]!.box, 10)] : [])]);
    slots.forEach((s, i) => {
      if (n === 1) { arcArrow(ctx, RING.x, RING.y, r, -Math.PI / 2 + 0.4, -Math.PI / 2 - 0.4, dir, a, at(1, m)); return; }
      const next = (i + 1) % n, span = arcSpan(RING.x, RING.y, r, ang(s), ang(slots[next]!), dir, keepOut[i]!, keepOut[next]!);
      if (span) arcArrow(ctx, RING.x, RING.y, r, span[0], span[1], dir, a, at(i * 2 + 1, m));
    });
    slots.forEach((s, i) => { tile(ctx, icons[i], s, a, at(i * 2, m), local, i); drawLabel(ctx, labels[i], at(i * 2, m), a); });
  } else if (g.layout === "stat") {
    const m = slots.length + 2, main = slots[0]!, p = at(1, m), count = clamp((local - entry * 0.25) / Math.max(0.4, entry * 0.75), 0, 1);
    tile(ctx, icons[0], main, a, at(0, m), local, 0);
    if (p > 0 && L.big) {
      const b = L.big, cy = b.box.y + b.box.h / 2, beat = 1 + 0.015 * Math.sin(local * 2.4);
      ctx.save(); ctx.globalAlpha = easeOut(p);
      const glow = ctx.createRadialGradient(CX, cy, 20, CX, cy, 460); glow.addColorStop(0, alpha(a.base, 0.32)); glow.addColorStop(1, alpha(a.base, 0));
      ctx.fillStyle = glow; ctx.fillRect(CX - 460, cy - 460, 920, 920);
      ctx.translate(CX, cy); ctx.scale(easeOutBack(p) * beat, easeOutBack(p) * beat); ctx.translate(-CX, -cy);
      drawLines(ctx, b.f, b.x, b.cy, "center", "#ffffff", g.stat?.trim() ? [countUp(b.f.lines[0]!, easeOut(count))] : b.f.lines);
      ctx.restore();
      ctx.save(); ctx.fillStyle = a.base; ctx.globalAlpha = easeOut(p); const w = 200 * easeOut(count); ctx.beginPath(); ctx.roundRect(CX - w / 2, L.bar, w, 10, 5); ctx.fill(); ctx.restore();
      drawLabel(ctx, labels[0], at(2, m), a);
    }
    slots.slice(1).forEach((s, i) => tile(ctx, icons[i + 1], s, a, at(2, m), local, i + 1));
  } else {
    const rows = slots.length, m = rows * 2;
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
      ctx.save(); ctx.translate(slide, 0); drawLabel(ctx, labels[i], p, a); ctx.restore();
      check(ctx, rtl ? 175 : 905, s.y, 40, a, tick);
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
