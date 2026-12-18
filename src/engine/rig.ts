import type { Appearance } from "@/core/characters";
import type { Pose } from "./pose";
import { ell, group, p, path, rrect, shade, type Shape } from "./shapes";

const INK = "#1c1426";
const W = 6;
const rad = (d: number) => (d * Math.PI) / 180;

type Limb = { d: string; upper: string; lower: string; ex: number; ey: number; angle: number };
function limb(x: number, y: number, a: number, b: number, l1: number, l2: number): Limb {
  const mx = x + Math.sin(rad(a)) * l1, my = y + Math.cos(rad(a)) * l1;
  const ex = mx + Math.sin(rad(a + b)) * l2, ey = my + Math.cos(rad(a + b)) * l2;
  return { d: p`M${x} ${y}L${mx} ${my}L${ex} ${ey}`, upper: p`M${x} ${y}L${mx} ${my}`, lower: p`M${mx} ${my}L${ex} ${ey}`, ex, ey, angle: a + b };
}
const tube = (l: Limb, w: number, upper: string, lower: string): Shape[] => [
  path(l.d, undefined, INK, w + W * 2), path(l.lower, undefined, lower, w), path(l.upper, undefined, upper, w),
];

/** Height of a character in rig units, used to frame previews. */
export const rigHeight = (a: Appearance) => 190 * a.proportions.height + 178 * a.proportions.height + 190 * a.proportions.head + 40;

/**
 * Builds one character. Origin is between the feet and the character faces +x.
 * Everything visible derives from the saved appearance, so a character looks identical in every episode.
 */
export function buildCharacter(a: Appearance, pose: Pose): Shape {
  const { height: h, width: wd, head: hd, eyes: es } = a.proportions;
  const has = (x: Appearance["accessories"][number]) => a.accessories.includes(x);
  const skin = a.skinColor, dark = shade(skin, -0.16), top = a.topColor, topDark = shade(top, -0.18);
  const legL = 96 * h, hipY = -190 * h, shY = hipY - 160 * h, neckY = hipY - 178 * h;
  const hw = 46 * wd, sw = 52 * wd, armW = 27 * Math.sqrt(wd), legW = 33 * Math.sqrt(wd), armL = 74 * h;
  const bare = a.outfit === "tshirt" || a.outfit === "apron";
  const skirt = a.outfit === "dress" || a.outfit === "school_uniform";
  const legColor = skirt ? skin : a.bottomColor;

  const leg = (x: number, A: number, B: number, far: boolean) => {
    const l = limb(x, hipY + 6, A, B, legL, legL - 20);
    const c = far ? shade(legColor, -0.16) : legColor;
    const shoe = far ? shade(a.shoeColor, -0.16) : a.shoeColor;
    return group([...tube(l, legW, c, skirt ? shade("#ffffff", far ? -0.12 : 0) : c), group([path(`M-22 -14Q-24 13 -20 13H42Q48 13 46 2Q42 -13 18 -16Q4 -20 -22 -14Z`, shoe, INK, W)], { x: l.ex, y: l.ey + 4, r: -(A + B) * 0.75 })]);
  };
  const arm = (x: number, A: number, B: number, far: boolean) => {
    const l = limb(x, shY + 20 * h, A, B, armL, armL);
    const sleeve = far ? topDark : top, hand = far ? dark : skin;
    const glove = a.outfit === "hero_suit" ? a.accentColor : hand;
    return group([...tube(l, armW, sleeve, bare ? hand : sleeve),
      group([path(ell(0, 10, 19, 20), glove, INK, W), path("M10 2Q24 2 22 14", undefined, INK, 5)], { x: l.ex, y: l.ey, r: -l.angle })]);
  };

  const hem = a.outfit === "kurta" ? hipY + 78 * h : skirt ? hipY + 88 * h : hipY + 16;
  const flare = a.outfit === "dress" ? 34 : a.outfit === "school_uniform" ? 22 : a.outfit === "kurta" ? 12 : 4;
  const bodyD = p`M${-sw + 8} ${shY}Q${-sw - 10} ${shY + 6} ${-sw - 6} ${shY + 40}L${-hw - 8} ${hipY - 10}L${-hw - flare} ${hem}Q0 ${hem + 14} ${hw + flare} ${hem}L${hw + 8} ${hipY - 10}L${sw + 6} ${shY + 40}Q${sw + 10} ${shY + 6} ${sw - 8} ${shY}Q0 ${shY - 16} ${-sw + 8} ${shY}Z`;
  const cx = 10; // centre line shifts towards the viewer side for a three-quarter look
  const decor: Shape[] = [];
  const collar = (c: string) => path(p`M${cx - 30} ${shY - 8}L${cx} ${shY + 22}L${cx + 30} ${shY - 8}L${cx + 18} ${shY - 16}H${cx - 18}Z`, c, INK, 5);
  const tie = (c: string) => path(p`M${cx - 9} ${shY + 10}L${cx + 9} ${shY + 10}L${cx + 15} ${shY + 92 * h}L${cx} ${shY + 112 * h}L${cx - 15} ${shY + 92 * h}Z`, c, INK, 5);
  switch (a.outfit) {
    case "tshirt": decor.push(path(p`M${-sw - 4} ${shY + 72 * h}Q0 ${shY + 88 * h} ${sw + 4} ${shY + 72 * h}`, undefined, a.accentColor, 20)); break;
    case "hoodie": decor.push(
      path(p`M${-38 * wd} ${hipY - 8}L${-27 * wd} ${hipY - 54 * h}H${40 * wd}L${50 * wd} ${hipY - 8}`, topDark, INK, 5),
      path(p`M${cx - 14} ${shY + 8}V${shY + 56}M${cx + 14} ${shY + 8}V${shY + 48}`, undefined, a.accentColor, 6)); break;
    case "shirt_tie": decor.push(tie(a.accentColor), collar(top)); break;
    case "kurta": decor.push(path(p`M${cx} ${shY}V${hipY - 34 * h}`, undefined, a.accentColor, 16), ...[26, 56, 86].map((y) => path(ell(cx, shY + y * h, 3.6, 3.6), INK)),
      path(p`M${-hw - flare + 4} ${hem - 8}Q0 ${hem + 6} ${hw + flare - 4} ${hem - 8}`, undefined, a.accentColor, 7)); break;
    case "dress": decor.push(path(p`M${-hw - 6} ${hipY - 14}Q0 ${hipY} ${hw + 6} ${hipY - 14}`, undefined, a.accentColor, 12)); break;
    case "hero_suit": decor.push(path(p`M${-hw - 7} ${hipY - 6}Q0 ${hipY + 10} ${hw + 7} ${hipY - 6}`, undefined, INK, 28), path(p`M${-hw - 6} ${hipY - 6}Q0 ${hipY + 10} ${hw + 6} ${hipY - 6}`, undefined, a.accentColor, 17),
      path(ell(cx, shY + 62 * h, 35, 31), a.accentColor, INK, 5), path(ell(cx, shY + 62 * h, 14, 14), undefined, shade(a.shoeColor, 0), 9)); break;
    case "school_uniform": decor.push(path(p`M${-hw - 8} ${hipY - 12}L${-hw - flare} ${hem}Q0 ${hem + 14} ${hw + flare} ${hem}L${hw + 8} ${hipY - 12}Q0 ${hipY} ${-hw - 8} ${hipY - 12}Z`, a.bottomColor, INK, W),
      path(p`M-18 ${hipY}L-24 ${hem + 2}M18 ${hipY}L24 ${hem + 2}`, undefined, shade(a.bottomColor, -0.3), 5), tie(a.accentColor), collar(top)); break;
    case "apron": decor.push(path(p`M${cx - 32 * wd} ${shY + 34 * h}H${cx + 28 * wd}L${cx + 38 * wd} ${hipY + 40}Q${cx} ${hipY + 56} ${cx - 44 * wd} ${hipY + 40}Z`, a.accentColor, INK, 5)); break;
  }
  if (has("dupatta")) decor.push(path(p`M${-sw - 2} ${shY + 4}Q${-sw * 0.2} ${shY + 66} ${sw + 2} ${shY + 2}L${sw + 8} ${shY + 34}Q${0} ${shY + 108} ${-sw - 10} ${shY + 36}Z`, a.accentColor, INK, 5),
    path(p`M${-sw - 4} ${shY + 18}L${-sw - 18} ${hipY + 30}L${-sw + 16} ${hipY + 34}L${-sw + 20} ${shY + 40}Z`, a.accentColor, INK, 5));

  const tail = a.species === "cat" ? group([path("M-30 0C-110 10 -130 -90 -86 -130", undefined, INK, 32), path("M-30 0C-110 10 -130 -90 -86 -130", undefined, skin, 20)], { y: hipY, r: pose.headTilt * 2.2 })
    : a.species === "dog" ? group([path("M-34 0Q-80 -20 -84 -74", undefined, INK, 36), path("M-34 0Q-80 -20 -84 -74", undefined, skin, 24)], { y: hipY, r: pose.headTilt * 4 })
    : a.species === "goat" ? path(p`M-40 ${hipY}Q-72 ${hipY - 10} -66 ${hipY - 42}Q-46 ${hipY - 34} -36 ${hipY - 18}Z`, skin, INK, W) : null;
  const cape = has("cape") && path(p`M${-sw + 4} ${shY + 2}Q${-sw - 74 - pose.tilt * 2} ${hipY - 30} ${-sw - 60 - pose.tilt * 3} ${-58 * h}Q${-10} ${-34 * h} ${sw - 6} ${-70 * h}L${sw - 8} ${shY + 2}Z`, a.shoeColor, INK, W);

  const body = group([
    cape, tail, arm(-sw + 10, pose.farA, pose.farB, true),
    leg(-hw * 0.5, pose.legFarA, pose.legFarB, true), leg(hw * 0.5, pose.legNearA, pose.legNearB, false),
    a.outfit === "hoodie" && path(ell(-4, shY - 2, 54 * wd, 26), topDark, INK, W),
    path(p`M-16 ${shY + 10}V${neckY - 16}`, undefined, INK, 44), path(p`M-2 ${shY + 8}V${neckY - 16}`, undefined, dark, 36),
    path(bodyD, top, INK, W), ...decor,
    group([head(a, pose, 92 * hd, es)], { y: neckY - 70 * hd + pose.headY, r: pose.headTilt }),
    arm(sw - 8, pose.nearA, pose.nearB, false),
  ]);
  return group([group([body], { r: pose.tilt, sx: 2 - pose.squash, sy: pose.squash })], { y: pose.y });
}

function head(a: Appearance, f: Pose, R: number, es: number): Shape {
  const skin = a.skinColor, dark = shade(skin, -0.16), hair = a.hairColor, animal = a.species !== "human";
  const has = (x: Appearance["accessories"][number]) => a.accessories.includes(x);
  const s = R / 92; // face features are authored for a radius of 92
  const back: Shape[] = [], front: Shape[] = [];

  switch (a.hairStyle) {
    case "long": back.push(path("M-96 -20Q-128 130 -84 150Q0 168 70 146Q104 110 92 -20Z", hair, INK, W)); break;
    case "ponytail": back.push(path("M-70 -58Q-170 -70 -158 46Q-150 96 -124 112Q-122 40 -74 8Z", hair, INK, W)); break;
    case "bun": back.push(path(ell(-52, -98, 44, 40), hair, INK, W)); break;
    case "curly": back.push(...[[-84, 10, 36], [-94, -38, 40], [84, -30, 32], [-70, 48, 28]].map(([x, y, r]) => path(ell(x!, y!, r!, r!), hair, INK, W))); break;
  }
  const cap = "M-94 -6Q-104 -100 0 -104Q100 -102 94 -18";
  switch (a.hairStyle) {
    case "short": front.push(path(`${cap}Q60 -62 20 -56Q-50 -52 -72 -12Q-82 4 -94 -6Z`, hair, INK, W)); break;
    case "side_part": front.push(path(`${cap}Q92 -46 66 -62Q10 -40 -44 -66Q-64 -50 -72 -8Q-84 6 -94 -6Z`, hair, INK, W)); break;
    case "spiky": front.push(path("M-94 0L-116 -44L-88 -54L-98 -104L-56 -92L-42 -140L-8 -106L26 -146L42 -100L86 -116L78 -70L104 -48L88 -24Q56 -62 12 -54Q-52 -54 -72 -10Z", hair, INK, W)); break;
    case "curly": front.push(path("M-92 -8Q-124 -40 -92 -66Q-94 -108 -50 -104Q-26 -136 8 -112Q48 -130 64 -94Q108 -84 94 -34Q84 -20 70 -42Q52 -34 38 -54Q16 -38 -4 -56Q-26 -36 -44 -52Q-58 -20 -76 -18Q-80 0 -92 -8Z", hair, INK, W)); break;
    case "long": case "ponytail": case "bun": front.push(path(`${cap}Q70 -40 30 -70Q-10 -34 -66 -38Q-70 -6 -82 8Q-94 8 -94 -6Z`, hair, INK, W)); break;
    case "mohawk": front.push(path("M-72 -60Q-84 -150 -30 -134Q-6 -164 20 -136Q66 -142 46 -84Q-6 -104 -72 -60Z", hair, INK, W)); break;
  }

  const skull = animal ? path("M-96 6Q-100 -88 0 -90Q100 -88 98 6Q96 84 4 88Q-90 84 -96 6Z", skin, INK, W) : path("M-92 -4Q-94 -94 0 -94Q94 -94 94 -2Q94 62 44 84Q10 98 -28 86Q-90 64 -92 -4Z", skin, INK, W);
  const ears: Shape[] = [];
  if (a.species === "human") ears.push(path(ell(-88, 10, 18, 23), skin, INK, W), path("M-94 4Q-82 8 -90 20", undefined, dark, 5));
  if (a.species === "cat") ears.push(path("M-86 -38L-92 -138L-22 -84Z", skin, INK, W), path("M-76 -62L-80 -112L-44 -84Z", "#f2a0b5"), path("M34 -84L90 -138L90 -40Z", skin, INK, W), path("M52 -86L80 -112L80 -64Z", "#f2a0b5"));
  if (a.species === "goat") ears.push(path("M-40 -78Q-70 -150 -112 -142Q-84 -120 -76 -62Z", "#d9c9a3", INK, W), path("M26 -84Q44 -158 92 -156Q66 -128 60 -70Z", "#d9c9a3", INK, W), path("M-84 -20Q-150 -20 -148 20Q-112 30 -84 8Z", skin, INK, W), path("M88 -22Q146 -26 148 12Q114 26 90 6Z", dark, INK, W));
  const floppy = a.species === "dog" ? [path("M-74 -74Q-140 -70 -128 44Q-112 74 -84 44Q-66 0 -52 -70Z", a.hairColor, INK, W), path("M66 -76Q126 -66 120 34Q108 62 88 36Q80 -10 52 -78Z", a.hairColor, INK, W)] : [];

  const open = Math.max(0, f.eyeOpen), eye = (x: number, near: boolean): Shape => {
    const rx = (near ? 24 : 21) * es, ry = 30 * es * Math.max(open, 0.04);
    if (f.smileEyes > 0.5) return path(p`M${x - rx} 2Q${x} ${-34 * es} ${x + rx} 2`, undefined, INK, 8);
    if (open < 0.14) return path(p`M${x - rx} -2Q${x} 8 ${x + rx} -2`, undefined, INK, 7);
    const r = 11.5 * es * f.pupil, px = x + f.lookX * (rx - r - 3), py = -8 + f.lookY * 12;
    const pry = Math.min(r * 1.15, ry - 2);
    return group([path(ell(x, -8, rx, ry), "#ffffff", INK, 5),
      a.species === "cat" ? path(ell(px, py, r * 0.95, pry * 1.1), "#7bbf3a") : null,
      path(ell(px, py, a.species === "cat" ? r * 0.5 : r, pry), INK), path(ell(px + r * 0.32, py - pry * 0.35, r * 0.32, r * 0.32), "#ffffff")]);
  };
  const ex1 = -24, ex2 = 44;
  const brow = (x: number, dir: 1 | -1, w: number) => path(p`M${x - w} ${-52 * Math.sqrt(es) + f.browY - f.browTilt * 11 * dir}Q${x} ${-60 * Math.sqrt(es) + f.browY} ${x + w} ${-52 * Math.sqrt(es) + f.browY + f.browTilt * 11 * dir}`, undefined, animal ? INK : shade(a.hairStyle === "none" ? "#3a2a20" : hair, -0.25), 9);

  const mx = 14, my = animal ? 54 : 50, mw = 30 * f.mouthWide, c = f.mouthCurve * 15;
  const mouth: Shape[] = [];
  if (f.mouthOpen < 0.06) mouth.push(path(p`M${mx - mw} ${my - c * 0.5}Q${mx} ${my + c * 1.2} ${mx + mw} ${my - c * 0.5}`, undefined, INK, 7));
  else {
    const H = 7 + 40 * f.mouthOpen, ty = my - c * 0.45 - H * 0.22;
    mouth.push(path(p`M${mx - mw} ${ty}Q${mx} ${ty + c * 0.45 - 4} ${mx + mw} ${ty}Q${mx + mw * 0.95} ${ty + H} ${mx} ${ty + H}Q${mx - mw * 0.95} ${ty + H} ${mx - mw} ${ty}Z`, "#6b1026", INK, 6));
    if (f.mouthOpen > 0.2) mouth.push(path(ell(mx, ty + H - 6 - H * 0.1, mw * 0.5, H * 0.16), "#ee6a7c"));
    if (f.mouthOpen > 0.28 && f.mouthWide > 0.7) mouth.push(path(p`M${mx - mw * 0.78} ${ty + 3}Q${mx} ${ty + c * 0.3} ${mx + mw * 0.78} ${ty + 3}L${mx + mw * 0.66} ${ty + 10}Q${mx} ${ty + c * 0.3 + 8} ${mx - mw * 0.66} ${ty + 10}Z`, "#ffffff"));
  }

  const muzzle: Shape[] = animal ? [
    path(a.species === "cat" ? ell(12, 44, 50, 34) : "M-44 44Q-44 8 12 8Q72 8 72 44Q70 82 12 84Q-42 82 -44 44Z", shade(skin, 0.42)),
    path("M-2 12Q12 4 28 12Q26 28 13 30Q2 28 -2 12Z", a.species === "cat" ? "#e5738d" : INK, INK, 4),
    a.species === "cat" ? path("M-40 36L-104 26M-40 48L-102 56M66 36L122 26M66 48L120 56", undefined, INK, 4) : null,
  ].filter(Boolean) as Shape[] : [path("M14 4Q34 18 16 24", undefined, shade(skin, -0.38), 7)];

  const extras: Shape[] = [];
  if (has("beard")) extras.push(path("M-84 10Q-84 106 10 108Q92 100 92 10Q76 34 60 30Q14 20 -30 30Q-66 36 -84 10Z", hair, INK, 5));
  const over: Shape[] = [];
  if (a.species === "goat") over.push(path("M-6 84Q12 128 32 82Z", "#efe6d2", INK, 5));
  if (has("moustache")) over.push(path("M14 30Q-6 22 -26 34Q-44 46 -54 32Q-50 60 -16 56Q6 54 14 42Q24 54 44 54Q74 56 78 30Q68 44 52 34Q32 22 14 30Z", hair, INK, 4));
  if (has("glasses")) over.push(path(`${ell(ex1, -8, 33, 33)}${ell(ex2 + 2, -8, 33, 33)}M9 -10Q12 -14 15 -10M-57 -10L-88 -4`, undefined, "#3a2530", 6));
  if (has("sunglasses")) over.push(path("M-60 -32H6Q8 14 -26 14Q-60 12 -60 -32ZM14 -32H82Q82 12 48 14Q16 14 14 -32ZM6 -26H14M-60 -26L-90 -18", "#15151c", INK, 6), path("M-48 -22L-30 -22M28 -22L46 -22", undefined, "#7d8aa5", 5));
  if (has("cap")) over.push(path("M-94 -34Q-92 -112 0 -112Q90 -112 92 -38Q0 -62 -94 -34Z", a.accentColor, INK, W), path("M40 -56Q120 -62 152 -30Q110 -22 60 -34Z", shade(a.accentColor, -0.2), INK, W));
  if (has("headphones")) over.push(path("M-92 -4Q-102 -116 0 -116Q60 -116 84 -70", undefined, INK, 20), path("M-92 -4Q-102 -116 0 -116Q60 -116 84 -70", undefined, a.accentColor, 9), path(rrect(-112, -22, 34, 60, 14), a.accentColor, INK, W));
  if (has("bow")) over.push(path("M-44 -96L-90 -126V-70ZM-44 -96L0 -128V-72Z", "#ffc928", INK, W), path(ell(-44, -97, 12, 13), "#f2a900", INK, 5));
  if (f.blush > 0.05) over.unshift(path(`${ell(-46, 34, 15, 9)}${ell(68, 34, 13, 9)}`, "#ff6b7d", undefined, undefined, 0.38 * f.blush));
  if (f.tears > 0.05) over.push(path(p`M-36 20Q-52 60 -42 ${92 * f.tears}Q-22 ${96 * f.tears} -20 20ZM36 20Q32 60 46 ${90 * f.tears}Q66 ${88 * f.tears} 56 20Z`, "#6cc7ff", "#2b86c9", 3, 0.85 * f.tears));
  if (f.sweat > 0.05) over.push(path("M-66 -66Q-84 -38 -68 -32Q-50 -36 -66 -66Z", "#7fd0ff", "#2b86c9", 4, f.sweat));

  return group([...back, ...ears, skull, ...extras, ...muzzle, ...mouth, eye(ex1, true), eye(ex2, false), group(front, { y: a.hairStyle === "curly" ? -24 : -15 }), ...floppy, brow(ex1, 1, 22), brow(ex2, -1, 20), ...over], { sx: s, sy: s });
}
