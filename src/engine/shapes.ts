/** A tiny retained scene graph of SVG paths. The same tree is painted to Canvas and rendered as React SVG. */
export type PathShape = { k: "path"; d: string; fill?: string; stroke?: string; sw?: number; o?: number };
export type GroupShape = { k: "g"; x?: number; y?: number; r?: number; sx?: number; sy?: number; o?: number; kids: Shape[] };
export type Shape = PathShape | GroupShape;

const n = (v: number) => Math.round(v * 100) / 100;
export const path = (d: string, fill?: string, stroke?: string, sw?: number, o?: number): PathShape => ({ k: "path", d, fill, stroke, sw, o });
export const group = (kids: (Shape | null | false | undefined)[], t: Omit<GroupShape, "k" | "kids"> = {}): GroupShape => ({ k: "g", ...t, kids: kids.filter(Boolean) as Shape[] });
export const ell = (cx: number, cy: number, rx: number, ry: number) =>
  `M${n(cx - rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx + rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx - rx)} ${n(cy)}Z`;
export const rrect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${n(x + r)} ${n(y)}H${n(x + w - r)}Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + r)}V${n(y + h - r)}Q${n(x + w)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)}H${n(x + r)}Q${n(x)} ${n(y + h)} ${n(x)} ${n(y + h - r)}V${n(y + r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}Z`;
/** Tagged template that rounds interpolated numbers. */
export const p = (s: TemplateStringsArray, ...v: number[]) => s.reduce((a, c, i) => a + c + (i < v.length ? n(v[i]!) : ""), "");

export function shade(hex: string, amount: number): string {
  const v = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  return "#" + [v >> 16, (v >> 8) & 255, v & 255].map((c) => mix(c).toString(16).padStart(2, "0")).join("");
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export function paint(ctx: Ctx, s: Shape): void {
  if (s.k === "g") {
    ctx.save();
    if (s.x || s.y) ctx.translate(s.x ?? 0, s.y ?? 0);
    if (s.r) ctx.rotate((s.r * Math.PI) / 180);
    if (s.sx !== undefined || s.sy !== undefined) ctx.scale(s.sx ?? 1, s.sy ?? 1);
    if (s.o !== undefined) ctx.globalAlpha *= s.o;
    for (const c of s.kids) paint(ctx, c);
    ctx.restore();
    return;
  }
  const d = new Path2D(s.d);
  const alpha = ctx.globalAlpha;
  if (s.o !== undefined) ctx.globalAlpha = alpha * s.o;
  if (s.fill) { ctx.fillStyle = s.fill; ctx.fill(d); }
  if (s.stroke) { ctx.strokeStyle = s.stroke; ctx.lineWidth = s.sw ?? 4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(d); }
  ctx.globalAlpha = alpha;
}
