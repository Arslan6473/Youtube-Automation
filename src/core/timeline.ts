import type { Graphic, Story } from "./story";
import { beatId, estimateSpeechSec } from "./story";
import { VIDEO, type Action, type Background, type CameraMove, type Expression, type MusicMood, type Position, type Sfx, type Transition } from "./vocab";

export type Keyed = { start: number; end: number };
export type ActorSegment = Keyed & { action: Action; expression: Expression; fromX: number; toX: number; facing: 1 | -1 };
export type ActorTrack = { character: string; segments: ActorSegment[] };
export type Word = Keyed & { text: string };
export type DialogueClip = Keyed & { id: string; character: string; text: string; audioStart: number; audioEnd: number; words: Word[] };
export type CameraKey = Keyed & { move: CameraMove; focusX: number };
export type TimelineScene = Keyed & { index: number; background: Background; transition: Transition; transitionDuration: number; actors: ActorTrack[]; camera: CameraKey; /** Set for explainer scenes: the renderer draws this instead of a background and actors. */ graphic?: Graphic };
export type SfxCue = { id: Sfx; at: number; volume: number };
export type Timeline = { duration: number; fps: number; scenes: TimelineScene[]; dialogue: DialogueClip[]; sfx: SfxCue[]; music: MusicMood; fit: "ok" | "short" | "long" };

const X: Record<Position, number> = { far_left: 190, left: 320, center: 540, right: 760, far_right: 890, offscreen_left: -260, offscreen_right: 1340 };
const LEAD = 0.12;
const TRANSITION = 0.4;
const END_HOLD = 1.3;
const MAX_HOLD = 3.2;
const MAX_BREATH = 0.6;
const SILENT: Partial<Record<Action, number>> = { faint: 1.4, dance: 1.8, jump: 0.8, laugh: 1.2, cry: 1.3, run: 0.9, walk: 1.2, facepalm: 1.1 };

/** Splits a clip into per-word timings weighted by length, so captions track speech without an aligner. */
export function timeWords(text: string, start: number, end: number): Word[] {
  const words = text.split(/\s+/).filter(Boolean);
  const weights = words.map((w) => [...w].length + 2 + (/[,;:،؛]$/.test(w) ? 2 : /[.!?…।۔؟]$/.test(w) ? 3 : 0));
  const total = weights.reduce((a, b) => a + b, 0);
  let t = start;
  return words.map((w, i) => {
    const d = ((end - start) * weights[i]!) / total;
    const word = { text: w, start: t, end: i === words.length - 1 ? end : t + d };
    t += d;
    return word;
  });
}

/**
 * Turns the AI's scene JSON into absolute times. `audioSec` holds the measured length of each voice clip,
 * keyed by beat id. Missing entries fall back to an estimate so scripts can be previewed before audio exists.
 */
export function buildTimeline(story: Story, audioSec: Record<string, number> = {}): Timeline {
  let speech = 0, pauses = 0, beats = 0;
  story.scenes.forEach((s, si) => s.beats.forEach((b, bi) => {
    speech += b.text ? (audioSec[beatId(si, bi)] ?? estimateSpeechSec(b.text)) + LEAD : (SILENT[b.action] ?? 0.9);
    pauses += b.pauseAfterMs / 1000;
    beats++;
  }));
  const fixed = speech + TRANSITION * (story.scenes.length - 1) + END_HOLD;
  // Stretch or squeeze only the silences. Speech is never time-warped here.
  const target = Math.min(Math.max(story.durationSec, VIDEO.minSec + 0.5), VIDEO.maxSec - 0.5);
  const scale = pauses > 0 ? Math.min(1.8, Math.max(0.25, (target - fixed) / pauses)) : 1;
  const natural = fixed + pauses * scale;
  const hold = END_HOLD + Math.min(MAX_HOLD - END_HOLD, Math.max(0, VIDEO.minSec + 0.2 - natural));
  // Still short: leave a small breath after every beat, which also helps scripts written without pauses.
  const breath = Math.min(MAX_BREATH, Math.max(0, VIDEO.minSec + 0.2 - natural - (hold - END_HOLD)) / beats);

  const scenes: TimelineScene[] = [];
  const dialogue: DialogueClip[] = [];
  const sfx: SfxCue[] = [];
  let t = 0;

  story.scenes.forEach((scene, si) => {
    const start = t;
    if (si > 0) {
      t += TRANSITION;
      if (scene.transition === "slide" || scene.transition === "wipe") sfx.push({ id: "whoosh", at: start, volume: 0.45 });
    }
    const state = new Map(scene.staging.map((s) => [s.character, { x: X[s.position], facing: (s.facing === "right" ? 1 : -1) as 1 | -1, expression: s.expression }]));
    const tracks = new Map<string, ActorSegment[]>(scene.staging.map((s) => [s.character, []]));
    let cursor = start;

    scene.beats.forEach((b, bi) => {
      const id = beatId(si, bi);
      const spoken = b.text ? audioSec[id] ?? estimateSpeechSec(b.text) : 0;
      const len = b.text ? spoken + LEAD : SILENT[b.action] ?? 0.9;
      const end = t + len + (b.pauseAfterMs / 1000) * scale + breath;
      for (const [slug, s] of state) {
        const segs = tracks.get(slug)!;
        if (slug !== b.character) {
          // Listeners turn towards whoever is acting.
          const actor = state.get(b.character);
          if (actor && Math.abs(actor.x - s.x) > 40) s.facing = actor.x > s.x ? 1 : -1;
          segs.push({ start: cursor, end, action: "idle", expression: s.expression, fromX: s.x, toX: s.x, facing: s.facing });
          continue;
        }
        const toX = b.moveTo ? X[b.moveTo] : s.x;
        const moving = Math.abs(toX - s.x) > 1;
        const action: Action = moving && b.action !== "run" && b.action !== "jump" && b.action !== "dance" ? "walk" : b.action === "idle" && b.text ? "talk" : b.action;
        if (moving) s.facing = toX > s.x ? 1 : -1;
        s.expression = b.expression;
        if (moving) {
          const speed = action === "run" ? 900 : 480;
          const arrive = Math.min(end, cursor + Math.abs(toX - s.x) / speed);
          segs.push({ start: cursor, end: arrive, action, expression: b.expression, fromX: s.x, toX, facing: s.facing });
          if (arrive < end) segs.push({ start: arrive, end, action: b.text ? "talk" : "idle", expression: b.expression, fromX: toX, toX, facing: s.facing });
        } else {
          segs.push({ start: cursor, end, action, expression: b.expression, fromX: s.x, toX, facing: s.facing });
        }
        s.x = toX;
      }
      if (b.text) {
        const a0 = t + LEAD, a1 = a0 + spoken;
        dialogue.push({ id, character: b.character, text: b.text, start: t, end: a1, audioStart: a0, audioEnd: a1, words: timeWords(b.text, a0, a1) });
      }
      // Effects punctuate the end of a line, or the start of a silent gag.
      if (b.sfx) sfx.push({ id: b.sfx, at: b.text ? t + LEAD + spoken : t + 0.05, volume: 0.8 });
      t = end;
      cursor = end;
    });

    if (si === story.scenes.length - 1) {
      t += hold;
      for (const segs of tracks.values()) {
        const last = segs.at(-1);
        if (last) {
          last.end = t;
          if (last.action === "talk") segs.splice(-1, 1, { ...last, end: cursor }, { ...last, start: cursor, end: t, action: "idle", fromX: last.toX });
        }
      }
    }
    const focusX = scene.camera.focus ? X[scene.staging.find((s) => s.character === scene.camera.focus)?.position ?? "center"] : 540;
    scenes.push({
      index: si, start, end: t, background: scene.background, transition: si === 0 ? "cut" : scene.transition, transitionDuration: si === 0 ? 0 : TRANSITION,
      actors: [...tracks].map(([character, segments]) => ({ character, segments })),
      camera: { start, end: t, move: scene.camera.move, focusX: Math.min(890, Math.max(190, focusX)) },
      ...(scene.graphic ? { graphic: scene.graphic } : {}),
    });
  });

  const duration = Math.round(t * VIDEO.fps) / VIDEO.fps;
  return { duration, fps: VIDEO.fps, scenes, dialogue, sfx, music: story.musicMood, fit: duration < VIDEO.minSec ? "short" : duration > VIDEO.maxSec ? "long" : "ok" };
}

export function sceneAt(tl: Timeline, t: number): TimelineScene {
  return tl.scenes.find((s) => t >= s.start && t < s.end) ?? tl.scenes.at(-1)!;
}
export function segmentAt(track: ActorTrack, t: number): ActorSegment | undefined {
  return track.segments.find((s) => t >= s.start && t < s.end) ?? (t < (track.segments[0]?.start ?? 0) ? track.segments[0] : track.segments.at(-1));
}
export function dialogueAt(tl: Timeline, t: number): DialogueClip | undefined {
  return tl.dialogue.find((d) => t >= d.start && t < d.end);
}
