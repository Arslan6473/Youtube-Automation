import type { Action, Expression } from "@/core/vocab";

/** Every animatable value of a character. All numeric, so any two poses can be blended. Angles are degrees; 0 hangs down, positive swings forward. */
export type Pose = {
  y: number; tilt: number; squash: number; headTilt: number; headY: number;
  nearA: number; nearB: number; farA: number; farB: number;
  legNearA: number; legNearB: number; legFarA: number; legFarB: number;
  browTilt: number; browY: number; eyeOpen: number; smileEyes: number; pupil: number; lookX: number; lookY: number;
  mouthCurve: number; mouthOpen: number; mouthWide: number; tears: number; blush: number; sweat: number;
};

type Face = Pick<Pose, "browTilt" | "browY" | "eyeOpen" | "smileEyes" | "pupil" | "lookX" | "lookY" | "mouthCurve" | "mouthOpen" | "mouthWide" | "tears" | "blush" | "sweat">;
const face = (f: Partial<Face>): Face => ({ browTilt: 0, browY: 0, eyeOpen: 1, smileEyes: 0, pupil: 1, lookX: 0.35, lookY: 0, mouthCurve: 0.15, mouthOpen: 0, mouthWide: 1, tears: 0, blush: 0, sweat: 0, ...f });

export const FACES: Record<Expression, Face> = {
  neutral: face({}),
  happy: face({ browY: -5, mouthCurve: 0.9, mouthWide: 1.15, blush: 0.6 }),
  laughing: face({ browY: -9, smileEyes: 1, mouthCurve: 1, mouthOpen: 0.75, mouthWide: 1.25, blush: 0.8 }),
  sad: face({ browTilt: -0.8, browY: -3, eyeOpen: 0.8, mouthCurve: -0.75, mouthWide: 0.85, lookY: 0.4 }),
  crying: face({ browTilt: -1, browY: -6, eyeOpen: 0.55, mouthCurve: -0.9, mouthOpen: 0.35, mouthWide: 1.05, tears: 1 }),
  angry: face({ browTilt: 1, browY: 8, eyeOpen: 0.78, pupil: 0.85, mouthCurve: -0.65, mouthWide: 0.95 }),
  surprised: face({ browY: -20, eyeOpen: 1.28, pupil: 0.68, mouthCurve: 0, mouthOpen: 0.6, mouthWide: 0.62 }),
  smug: face({ browTilt: 0.35, browY: -2, eyeOpen: 0.58, mouthCurve: 0.65, mouthWide: 0.8, lookX: 0.7 }),
  confused: face({ browTilt: -0.35, browY: -8, eyeOpen: 1.05, mouthCurve: -0.25, mouthWide: 0.65, lookX: -0.2, lookY: -0.4 }),
  scared: face({ browTilt: -0.9, browY: -14, eyeOpen: 1.22, pupil: 0.55, mouthCurve: -0.5, mouthOpen: 0.25, mouthWide: 1.1, sweat: 1 }),
};

const sin = Math.sin;
const TAU = Math.PI * 2;
const ease = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

/** Body keyframes for each action at `t` seconds into it. Pure and deterministic. */
export function poseFor(action: Action, expression: Expression, t: number, seed = 0): Pose {
  const breath = sin((t + seed) * 2.4);
  const p: Pose = {
    y: 0, tilt: 0, squash: 1 + breath * 0.008, headTilt: breath * 0.8, headY: breath * 1.5,
    nearA: 10 + breath * 1.5, nearB: 14, farA: -10 - breath * 1.5, farB: 8, legNearA: 5, legNearB: -3, legFarA: -5, legFarB: -3, ...FACES[expression],
  };
  switch (action) {
    case "idle": break;
    case "talk": {
      // Overlapping slow sines read as natural gesturing instead of a loop.
      const g = sin(t * 5.1 + seed) * 0.6 + sin(t * 3.3 + seed * 2) * 0.4;
      p.nearA = 34 + g * 16; p.nearB = 72 + g * 24;
      p.farA = 8 - g * 10; p.farB = 46 - g * 18;
      p.headTilt = sin(t * 4.2 + seed) * 3.5; p.headY = Math.abs(sin(t * 6.1)) * -4; p.tilt = g * 1.4;
      break;
    }
    case "walk": case "run": {
      const run = action === "run", f = run ? 2.6 : 1.7, a = sin(t * f * TAU), amp = run ? 46 : 27;
      p.legNearA = a * amp; p.legFarA = -a * amp;
      p.legNearB = -Math.max(0, sin(t * f * TAU + 1.9)) * (run ? 85 : 42); p.legFarB = -Math.max(0, sin(t * f * TAU + 1.9 + Math.PI)) * (run ? 85 : 42);
      p.nearA = -a * amp * 0.9; p.farA = a * amp * 0.9; p.nearB = run ? 85 : 28; p.farB = run ? 85 : 28;
      p.y = -Math.abs(sin(t * f * TAU)) * (run ? 24 : 9); p.tilt = run ? 12 : 3;
      break;
    }
    case "jump": {
      const c = (t % 0.8) / 0.8, up = c < 0.2 ? 0 : sin(((c - 0.2) / 0.8) * Math.PI);
      p.y = -up * 150; p.squash = c < 0.2 ? 1 - ease(c / 0.1) * 0.14 * (1 - ease((c - 0.1) / 0.1)) : 1 + up * 0.05;
      p.nearA = 20 + up * 130; p.farA = -20 - up * 120; p.nearB = 20; p.farB = -20; p.legNearA = 8 + up * 26; p.legNearB = -up * 60; p.legFarA = -8 - up * 10; p.legFarB = -up * 42;
      break;
    }
    case "laugh": {
      const h = Math.abs(sin(t * 11));
      p.y = -h * 9; p.squash = 1 - h * 0.025; p.headTilt = -9 + h * 5; p.tilt = -4; p.nearA = 26; p.nearB = 98; p.farA = 18; p.farB = 92;
      Object.assign(p, FACES.laughing, { mouthOpen: 0.5 + h * 0.4 });
      break;
    }
    case "cry": {
      const s = sin(t * 9);
      p.headTilt = 9 + s * 2; p.headY = 8 + s * 2; p.tilt = 5; p.nearA = 58 + s * 4; p.nearB = 112; p.farA = 46 - s * 4; p.farB = 118; p.squash = 0.975 + s * 0.008;
      Object.assign(p, FACES.crying, { mouthOpen: 0.35 + Math.abs(s) * 0.25 });
      break;
    }
    case "angry": {
      const s = sin(t * 17);
      p.tilt = 5 + s * 0.7; p.nearA = -18 + s * 3; p.nearB = 62; p.farA = -30 - s * 3; p.farB = 62; p.headY = 5; p.headTilt = 4 + s;
      Object.assign(p, FACES.angry);
      break;
    }
    case "gasp": {
      const k = ease(t / 0.14);
      p.y = -sin(Math.min(1, t / 0.28) * Math.PI) * 34; p.tilt = -7 * k; p.nearA = 18 + 70 * k; p.nearB = 20 + 85 * k; p.farA = -10 + 66 * k; p.farB = 20 + 88 * k;
      Object.assign(p, FACES.surprised);
      break;
    }
    case "point": {
      const k = ease(t / 0.16);
      p.nearA = 10 + 76 * k + sin(t * 7) * 2.5; p.nearB = 14 - 8 * k; p.tilt = 4 * k; p.farA = -18; p.farB = 60 * k;
      break;
    }
    case "wave": p.nearA = 128; p.nearB = 28 + sin(t * 11) * 28; p.headTilt = 4; break;
    case "shrug": {
      const k = ease(t / 0.2) * (0.85 + 0.15 * sin(t * 3));
      p.nearA = 10 + 30 * k; p.nearB = 14 + 84 * k; p.farA = -10 - 30 * k; p.farB = 8 - 92 * k; p.headTilt = 9 * k; p.headY = 7 * k;
      break;
    }
    case "facepalm": {
      const k = ease(t / 0.22);
      p.nearA = 10 + 66 * k; p.nearB = 14 + 122 * k; p.headTilt = 13 * k; p.headY = 9 * k; p.eyeOpen = 1 - 0.95 * k; p.mouthCurve = -0.5; p.mouthOpen = 0;
      break;
    }
    case "dance": {
      const b = sin(t * 9.4), b2 = sin(t * 4.7);
      p.y = -Math.abs(b) * 20; p.tilt = b2 * 9; p.headTilt = -b2 * 11; p.nearA = 96 + b * 42; p.nearB = 42; p.farA = -96 + b * 42; p.farB = -42; p.legNearA = 12 + b2 * 15; p.legFarA = -12 + b2 * 15; p.legNearB = -Math.max(0, b) * 34; p.legFarB = -Math.max(0, -b) * 34;
      break;
    }
    case "faint": {
      const k = ease((t - 0.25) / 0.5);
      p.tilt = -88 * k + (t < 0.25 ? sin(t * 40) * 2 : 0); p.y = -34 * k; p.nearA = 10 + 105 * k; p.farA = -10 - 60 * k; p.legNearA = 5 + 12 * k; p.eyeOpen = 1 - k; p.mouthOpen = 0.35 * k;
      break;
    }
  }
  return p;
}

export function blend(a: Pose, b: Pose, k: number): Pose {
  const e = ease(k), out = {} as Pose;
  for (const key of Object.keys(b) as (keyof Pose)[]) out[key] = a[key] + (b[key] - a[key]) * e;
  return out;
}

/** 1 = open, 0 = shut. Irregular but repeatable per character. */
export function blinkAt(t: number, seed: number): number {
  const period = 2.7 + (seed % 7) * 0.23, phase = (t + seed * 1.37) % period;
  return phase < 0.15 ? Math.abs(phase - 0.075) / 0.075 : 1;
}

export const seedOf = (slug: string) => [...slug].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
