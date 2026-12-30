import type { CastMember } from "@/core/characters";
import { dialogueAt, sceneAt, segmentAt, type ActorTrack, type DialogueClip, type Timeline, type TimelineScene } from "@/core/timeline";
import { VIDEO } from "@/core/vocab";
import { BG, backgroundBitmap } from "./backgrounds";
import { drawGraphicScene } from "./graphics/explainer";
import { mouthAt, type Envelope } from "./lipsync";
import { blend, blinkAt, poseFor, seedOf, type Pose } from "./pose";
import { buildCharacter } from "./rig";
import { balanceLines, isRtl, lineHeight, placeWords, textFont, wrapWords } from "./text-layout";
import { ell, paint, path } from "./shapes";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type RenderInput = { timeline: Timeline; cast: CastMember[]; title: string; envelopes?: Record<string, Envelope>; subtitles?: boolean };

const FEET_Y = 1352;
const STAGE_SCALE = 1.62;
const CAPTION_Y = 1532; // above the region covered by the Shorts title and buttons
const BLEND = 0.16;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (x: number) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); };

let fonts: Promise<void> | null = null, urduFont: Promise<void> | null = null;
/** Text in this render that is drawn right to left, so its font must be loaded first. */
export const needsRtlFont = (input: Pick<RenderInput, "title" | "timeline">) =>
  isRtl(input.title) || input.timeline.dialogue.some((d) => isRtl(d.text)) || input.timeline.scenes.some((s) => !!s.graphic && (isRtl(s.graphic.heading) || s.graphic.labels.some(isRtl)));
/**
 * Loads the caption fonts. The Urdu font (Noto Nastaliq Urdu, SIL OFL 1.1, licence next to the file) is fetched only for
 * renders with right-to-left text, so English and Hindi never wait for it or fail because of it. An Urdu render whose
 * font cannot load fails rather than drawing boxes.
 */
export function loadFonts(base = "", rtl = false): Promise<void> {
  const latin = (fonts ??= (async () => {
    const faces = [
      new FontFace("Baloo 2", `url(${base}/fonts/baloo2-latin.woff2)`, { weight: "400 800" }),
      new FontFace("Baloo 2", `url(${base}/fonts/baloo2-devanagari.woff2)`, { weight: "400 800", unicodeRange: "U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20A8, U+20B9, U+25CC, U+A830-A839, U+A8E0-A8FF" }),
    ];
    for (const f of await Promise.all(faces.map((x) => x.load()))) document.fonts.add(f);
  })().catch((e) => { fonts = null; throw e; }));
  if (!rtl) return latin;
  const urdu = (urduFont ??= new FontFace("Noto Nastaliq Urdu", `url(${base}/fonts/noto-nastaliq-urdu-arabic.woff2)`, { weight: "400 700", unicodeRange: "U+0600-06FF, U+0750-077F, U+0870-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FEFC" })
    .load().then((f) => { document.fonts.add(f); }).catch((e: Error) => { urduFont = null; throw new Error(`The Urdu subtitle font could not be loaded: ${e.message}`); }));
  return Promise.all([latin, urdu]).then(() => undefined);
}

export function actorPose(track: ActorTrack, t: number, clip: DialogueClip | undefined, env: Envelope | undefined): { pose: Pose; x: number; facing: 1 | -1 } | null {
  const seg = segmentAt(track, t);
  if (!seg) return null;
  const seed = seedOf(track.character), local = Math.max(0, t - seg.start);
  let pose = poseFor(seg.action, seg.expression, local, seed);
  const prev = track.segments[track.segments.indexOf(seg) - 1];
  if (prev && local < BLEND) pose = blend(poseFor(prev.action, prev.expression, prev.end - prev.start, seed), pose, local / BLEND);
  if (clip && clip.character === track.character) {
    const m = mouthAt(clip, env, t);
    pose.mouthOpen = m.open; pose.mouthWide *= m.wide;
  }
  pose.eyeOpen *= blinkAt(t, seed);
  const k = seg.end > seg.start ? clamp((t - seg.start) / (seg.end - seg.start), 0, 1) : 1;
  return { pose, x: seg.fromX + (seg.toX - seg.fromX) * k, facing: seg.facing };
}

function camera(scene: TimelineScene, tl: Timeline, t: number): { zoom: number; x: number; y: number } {
  const { move, focusX } = scene.camera, k = smooth((t - scene.start) / (scene.end - scene.start));
  let zoom = 1.04, x = 540, y = 960;
  if (move === "zoom_in") { zoom = 1.02 + 0.12 * k; x = 540 + (focusX - 540) * 0.16 * k; y = 960 + 30 * k; }
  else if (move === "zoom_out") { zoom = 1.16 - 0.13 * k; x = 540 + (focusX - 540) * 0.2 * (1 - k); y = 990 - 30 * k; }
  else if (move === "pan_left") { zoom = 1.1; x = 600 - 120 * k; }
  else if (move === "pan_right") { zoom = 1.1; x = 480 + 120 * k; }
  else if (move === "shake") { const a = 10 * Math.exp(-(t - scene.start) * 0.7) + 2; zoom = 1.08; x = 540 + Math.sin(t * 47) * a; y = 960 + Math.cos(t * 39) * a; }
  else if (move === "punch_in") {
    // Alternate framing on each line, the way a sketch is cut between speakers.
    const lines = tl.dialogue.filter((d) => d.start >= scene.start && d.start < scene.end), i = lines.findLastIndex((d) => d.start <= t), cur = lines[i];
    if (cur && i % 2 === 1) {
      const track = scene.actors.find((a) => a.character === cur.character), seg = track && segmentAt(track, t);
      const e = smooth((t - cur.start) / 0.12);
      zoom = 1.04 + 0.26 * e; x = 540 + ((seg?.toX ?? 540) - 540) * 0.62 * e; y = 960 + 40 * e;
    }
  } else zoom = 1.04 + 0.03 * k;
  const hw = VIDEO.width / 2 / zoom, hh = VIDEO.height / 2 / zoom;
  return { zoom, x: clamp(x, BG.x + hw, BG.x + BG.w - hw), y: clamp(y, BG.y + hh, BG.y + BG.h - hh) };
}

function drawScene(ctx: Ctx, input: RenderInput, scene: TimelineScene, t: number): void {
  // Explainer scenes are motion graphics: no background picture, no actors.
  if (scene.graphic) { drawGraphicScene(ctx, scene.graphic, t - scene.start, scene.end - scene.start, t); return; }
  const cam = camera(scene, input.timeline, t), clip = dialogueAt(input.timeline, t);
  ctx.save();
  ctx.translate(540, 960); ctx.scale(cam.zoom, cam.zoom); ctx.translate(-cam.x, -cam.y);
  ctx.drawImage(backgroundBitmap(scene.background), BG.x, BG.y, BG.w, BG.h);
  const actors = scene.actors.map((track) => ({ track, a: actorPose(track, t, clip, clip && input.envelopes?.[clip.id]) })).filter((x) => x.a);
  // The speaker is drawn last so gestures are never hidden.
  actors.sort((p, q) => Number(p.track.character === clip?.character) - Number(q.track.character === clip?.character));
  for (const { track, a } of actors) {
    const member = input.cast.find((c) => c.slug === track.character);
    if (!member || !a) continue;
    const air = clamp(1 + a.pose.y / 320, 0.4, 1);
    ctx.save();
    ctx.translate(a.x, FEET_Y);
    paint(ctx, path(ell(0, 4, 118 * member.appearance.proportions.width * air, 22 * air), "#140b1e", undefined, undefined, 0.28));
    ctx.scale(STAGE_SCALE * a.facing, STAGE_SCALE);
    paint(ctx, buildCharacter(member.appearance, a.pose));
    ctx.restore();
  }
  ctx.restore();
}

export type CaptionGroup = { start: number; end: number; words: DialogueClip["words"] };
/** Short caption groups, at most 4 words and about 20 characters, so each fits one or two large lines. */
export function captionGroups(clip: DialogueClip): CaptionGroup[] {
  const out: CaptionGroup[] = [];
  let cur: DialogueClip["words"] = [], chars = 0;
  const flush = () => { if (cur.length) out.push({ start: cur[0]!.start, end: cur.at(-1)!.end, words: cur }); cur = []; chars = 0; };
  for (const w of clip.words) {
    const len = [...w.text].length;
    if (cur.length >= 4 || (cur.length && chars + len > 20)) flush();
    cur.push(w); chars += len + 1;
    if (/[.!?।۔؟]$/.test(w.text)) flush();
  }
  flush();
  return out;
}

/** The lowest point a caption may reach: below it the Shorts player shows the title, channel and buttons. */
export const CAPTION_SAFE_BOTTOM = 1640;

export type CaptionLayout = { size: number; rtl: boolean; lineHeight: number; lines: { text: string; x: number; drawX: number; word: CaptionGroup["words"][number] }[][]; shiftY: number };
/**
 * Sizes, breaks and places one caption group around (0, 0). Urdu words are spaced by their ink, since Nastaliq swashes
 * (such as ے) reach past a word's advance width, and the block is lifted when its lowest ink would pass the safe bottom.
 */
export function layoutCaption(ctx: Ctx, words: CaptionGroup["words"], text: string): CaptionLayout {
  const rtl = isRtl(text), up = (s: string) => s.toUpperCase();
  let size = rtl ? 80 : 88;
  ctx.direction = rtl ? "rtl" : "ltr"; // keeps Urdu punctuation such as ؟ on the correct side of its word
  ctx.textAlign = "left"; ctx.textBaseline = "middle";
  const font = () => { ctx.font = textFont(size, rtl); };
  const measure = (s: string) => { const m = ctx.measureText(s); return rtl ? { w: Math.max(m.width, m.actualBoundingBoxLeft + m.actualBoundingBoxRight), lead: m.actualBoundingBoxLeft, down: m.actualBoundingBoxDescent } : { w: m.width, lead: 0, down: m.actualBoundingBoxDescent }; };
  font();
  const space = () => size * 0.26, width = (ws: typeof words) => ws.reduce((a, w) => a + measure(up(w.text)).w, 0) + space() * (ws.length - 1);
  const groups = balanceLines(words, width, 900);
  const widest = Math.max(...groups.map(width));
  if (widest > 900) { size = Math.floor((size * 900) / widest); font(); }
  const lh = lineHeight(size, rtl);
  const lines = groups.map((ws) => { const ms = ws.map((w) => measure(up(w.text))), xs = placeWords(ws.map((w) => w.text), ms.map((m) => m.w), space(), rtl); return ws.map((w, i) => ({ text: up(w.text), x: xs[i]!, drawX: xs[i]! + ms[i]!.lead, word: w })); });
  const lowest = (lines.length - 1) / 2 * lh + Math.max(...groups.at(-1)!.map((w) => measure(up(w.text)).down)) + size * 0.12; // ink plus half the outline
  return { size, rtl, lineHeight: lh, lines, shiftY: Math.min(0, CAPTION_SAFE_BOTTOM - (CAPTION_Y + lowest)) };
}

function caption(ctx: Ctx, clip: DialogueClip, t: number): void {
  const groups = captionGroups(clip), g = groups.find((x, i) => t < (groups[i + 1]?.start ?? Infinity)) ?? groups.at(-1);
  if (!g) return;
  ctx.save();
  drawCaption(ctx, layoutCaption(ctx, g.words, clip.text), t, 0.86 + 0.14 * smooth((t - g.start) / 0.09));
  ctx.restore();
}

/** Draws a laid-out caption at its place above the Shorts controls. `pop` scales it in as a group appears. */
export function drawCaption(ctx: Ctx, l: CaptionLayout, t: number, pop = 1): void {
  ctx.save();
  ctx.translate(540, CAPTION_Y + l.shiftY); ctx.scale(pop, pop); ctx.lineJoin = "round";
  l.lines.forEach((ws, li) => {
    const y = (li - (l.lines.length - 1) / 2) * l.lineHeight;
    for (const w of ws) {
      const on = t >= w.word.start && t < w.word.end;
      ctx.strokeStyle = "#140b1e"; ctx.lineWidth = l.size * 0.24; ctx.strokeText(w.text, w.drawX, y);
      ctx.fillStyle = on ? "#ffd60a" : "#ffffff"; ctx.fillText(w.text, w.drawX, y);
    }
  });
  ctx.restore();
}

function titleCard(ctx: Ctx, title: string, t: number): void {
  const k = smooth(t / 0.2) * (1 - smooth((t - 2.5) / 0.25));
  if (k <= 0) return;
  const rtl = isRtl(title), size = rtl ? 54 : 62, lh = rtl ? 96 : 70;
  ctx.save();
  ctx.font = textFont(size, rtl); ctx.direction = rtl ? "rtl" : "ltr"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const lines = wrapWords(title, (s) => ctx.measureText(s).width, 820);
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 84, h = lines.length * lh + 44;
  ctx.translate(540, 290 - (1 - k) * 70); ctx.globalAlpha = k; ctx.rotate(-0.02);
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 26); ctx.fillStyle = "#ffd60a"; ctx.fill(); ctx.strokeStyle = "#140b1e"; ctx.lineWidth = 8; ctx.stroke();
  ctx.fillStyle = "#140b1e"; lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lh + 5));
  ctx.restore();
}

/** Paints the frame at time `t`. Depends only on its arguments, so preview and export are identical. */
export function renderFrame(ctx: Ctx, input: RenderInput, t: number): void {
  const { timeline: tl } = input, scene = sceneAt(tl, t), prev = tl.scenes[scene.index - 1];
  ctx.save();
  ctx.setTransform(ctx.canvas.width / VIDEO.width, 0, 0, ctx.canvas.height / VIDEO.height, 0, 0);
  const k = prev && scene.transitionDuration ? smooth((t - scene.start) / scene.transitionDuration) : 1;
  if (k >= 1 || !prev || scene.transition === "cut") drawScene(ctx, input, scene, t);
  else {
    const old = () => drawScene(ctx, input, prev, scene.start - 0.001);
    if (scene.transition === "fade") { old(); ctx.save(); ctx.fillStyle = "#140b1e"; ctx.globalAlpha = Math.min(1, k * 2); ctx.fillRect(0, 0, 1080, 1920); ctx.restore(); if (k > 0.5) { drawScene(ctx, input, scene, t); ctx.save(); ctx.globalAlpha = 2 - k * 2; ctx.fillStyle = "#140b1e"; ctx.fillRect(0, 0, 1080, 1920); ctx.restore(); } }
    else if (scene.transition === "slide") {
      for (const [x, fn] of [[-1080 * k, old], [1080 * (1 - k), () => drawScene(ctx, input, scene, t)]] as const) { ctx.save(); ctx.beginPath(); ctx.rect(x, 0, 1080, 1920); ctx.clip(); ctx.translate(x, 0); fn(); ctx.restore(); }
    } else {
      old(); ctx.save(); ctx.beginPath();
      if (scene.transition === "wipe") { const x = k * 1480; ctx.moveTo(0, 0); ctx.lineTo(x, 0); ctx.lineTo(x - 400, 1920); ctx.lineTo(0, 1920); } else ctx.arc(540, 960, 1110 * k, 0, 7);
      ctx.clip(); drawScene(ctx, input, scene, t); ctx.restore();
    }
  }
  const clip = dialogueAt(tl, t);
  if (clip && input.subtitles !== false) caption(ctx, clip, t);
  titleCard(ctx, input.title, t);
  ctx.restore();
}
