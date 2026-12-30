import { z } from "zod";
import type { CastMember } from "./characters";
import { ACCENTS, ACTIONS, BACKGROUNDS, CAMERA_MOVES, CATEGORIES, EXPRESSIONS, GRAPHIC_ICONS, GRAPHIC_LAYOUTS, LANGUAGES, MUSIC_MOODS, POSITIONS, SFX, TECH_TOPICS, TRANSITIONS, VIDEO } from "./vocab";

const text = (max: number) => z.string().trim().min(1).max(max);

export const beatSchema = z.object({
  /** null for a silent action beat. */
  text: z.string().trim().max(160).nullable().transform((t) => t || null),
  character: text(24),
  expression: z.enum(EXPRESSIONS),
  action: z.enum(ACTIONS),
  moveTo: z.enum(POSITIONS).nullable(),
  sfx: z.enum(SFX).nullable(),
  pauseAfterMs: z.number().int().min(0).max(2500),
});
export type Beat = z.infer<typeof beatSchema>;

/** The motion graphic of an explainer scene. Comedy scenes have none. Labels follow the episode language. */
export const graphicSchema = z.object({
  layout: z.enum(GRAPHIC_LAYOUTS),
  heading: text(48),
  icons: z.array(z.enum(GRAPHIC_ICONS)).min(1).max(4),
  labels: z.array(text(40)).max(4),
  stat: z.string().trim().max(12).nullable(),
  accent: z.enum(ACCENTS),
});
export type Graphic = z.infer<typeof graphicSchema>;

export const sceneSchema = z.object({
  background: z.enum(BACKGROUNDS),
  backgroundDescription: text(300),
  description: text(400),
  transition: z.enum(TRANSITIONS),
  camera: z.object({ move: z.enum(CAMERA_MOVES), focus: z.string().trim().max(24).nullable() }),
  staging: z.array(z.object({
    character: text(24),
    position: z.enum(POSITIONS),
    facing: z.enum(["left", "right"]),
    expression: z.enum(EXPRESSIONS),
  })).min(1).max(4),
  beats: z.array(beatSchema).min(1).max(14),
  graphic: graphicSchema.optional(),
});
export type Scene = z.infer<typeof sceneSchema>;

export const storySchema = z.object({
  title: text(90),
  summary: text(500),
  category: z.enum([...CATEGORIES, ...TECH_TOPICS]),
  language: z.enum(LANGUAGES),
  durationSec: z.number().min(VIDEO.minSec).max(VIDEO.maxSec),
  hook: text(200),
  punchline: text(240),
  musicMood: z.enum(MUSIC_MOODS),
  characters: z.array(text(24)).min(1).max(4),
  // Comedy asks for 2 to 4 scenes; an explainer has up to 6.
  scenes: z.array(sceneSchema).min(1).max(6),
  metadata: z.object({
    description: text(600),
    tags: z.array(text(30)).min(3).max(15),
    hashtags: z.array(text(30)).min(1).max(6),
  }),
});
export type Story = z.infer<typeof storySchema>;

/** What the comedy writer may return: comedy categories, at most 5 scenes and no graphics (unknown keys are dropped). */
export const comedyStorySchema = storySchema.extend({
  category: z.enum(CATEGORIES),
  scenes: z.array(sceneSchema.omit({ graphic: true })).min(1).max(5),
});

/** Rough speaking rate used before real audio exists. Devanagari words run slightly longer. */
export function estimateSpeechSec(line: string, speed = 1): number {
  const words = line.split(/\s+/).filter(Boolean).length;
  return Math.max(0.5, (words / 2.75 + 0.22) / speed);
}

export function estimateStorySec(story: Story): number {
  let t = 1.2;
  for (const s of story.scenes) for (const b of s.beats) t += (b.text ? estimateSpeechSec(b.text) : 0.9) + b.pauseAfterMs / 1000;
  return t;
}

export type StoryIssue = { path: string; message: string };

/** A letter from any script other than Latin (Urdu, Hindi, ...). */
const NOT_LATIN = /(?![\p{Script=Latin}])\p{L}/u;
/** Suicide and self-harm in English, Roman Urdu, Urdu and Hindi. */
const DARK = /suicid|self[- ]?harm|kill (him|her|my|your|them)sel|khud ?kushi|خود ?کشی|اپنی جان لے|आत्महत्या|ख़ुदकुशी|खुदकुशी/iu;

/** Rules Zod cannot express: cast integrity, the 3-second hook and whether the script fits the running time. */
export function checkStory(story: Story, cast: CastMember[]): StoryIssue[] {
  const issues: StoryIssue[] = [];
  const known = new Set(cast.map((c) => c.slug));
  const declared = new Set(story.characters);
  const add = (path: string, message: string) => issues.push({ path, message });

  for (const c of declared) if (!known.has(c)) add("characters", `Unknown character "${c}". Use only: ${[...known].join(", ")}`);
  let lines = 0;
  story.scenes.forEach((scene, si) => {
    const onStage = new Set<string>();
    scene.staging.forEach((s, i) => {
      if (!declared.has(s.character)) add(`scenes[${si}].staging[${i}]`, `"${s.character}" is not in the characters list`);
      if (onStage.has(s.character)) add(`scenes[${si}].staging[${i}]`, `"${s.character}" is staged twice`);
      onStage.add(s.character);
    });
    const spots = scene.staging.map((s) => s.position).filter((p) => !p.startsWith("offscreen"));
    if (new Set(spots).size !== spots.length) add(`scenes[${si}].staging`, "Two characters share the same position");
    scene.beats.forEach((b, i) => {
      if (b.text) lines++;
      if (!onStage.has(b.character)) add(`scenes[${si}].beats[${i}]`, `"${b.character}" acts without being in this scene's staging`);
    });
    if (scene.camera.focus && !onStage.has(scene.camera.focus)) add(`scenes[${si}].camera.focus`, `"${scene.camera.focus}" is not in this scene`);
  });
  if (lines < 4) add("scenes", "Write at least 4 spoken lines");

  // YouTube limits ads on suicide and self-harm even as a joke, so those words send the story back in any language.
  const said = (b: { text: string | null }) => b.text ?? "";
  story.scenes.forEach((scene, si) => scene.beats.forEach((b, i) => { if (DARK.test(said(b))) add(`scenes[${si}].beats[${i}]`, "No suicide, self-harm or killing, not even as a joke. Rewrite this line"); }));
  for (const [path, v] of [["title", story.title], ["summary", story.summary]] as const) if (DARK.test(v)) add(path, "No suicide, self-harm or killing, not even as a joke");

  // The title and everything YouTube shows besides the video stay in English, whatever language the characters speak.
  const english = (path: string, value: string) => { if (NOT_LATIN.test(value)) add(path, "Write this in plain English with Latin letters only; only the spoken lines follow the episode language"); };
  english("title", story.title); english("summary", story.summary); english("metadata.description", story.metadata.description);
  story.metadata.tags.forEach((t, i) => english(`metadata.tags[${i}]`, t)); story.metadata.hashtags.forEach((t, i) => english(`metadata.hashtags[${i}]`, t));

  const first = story.scenes[0]?.beats[0];
  if (first && !first.text && first.pauseAfterMs > 1200) add("scenes[0].beats[0]", "The hook must land in the first 3 seconds: start talking or acting immediately");
  if (first?.text && estimateSpeechSec(first.text) > 5) add("scenes[0].beats[0]", "The opening line is too long for a hook. Keep it under 12 words");

  const est = estimateStorySec(story);
  if (est < VIDEO.minSec * 0.82) add("scenes", `Script runs about ${Math.round(est)}s. Add dialogue to reach at least ${VIDEO.minSec}s`);
  if (est > VIDEO.maxSec * 1.02) add("scenes", `Script runs about ${Math.round(est)}s. Cut it below ${VIDEO.maxSec}s`);
  return issues;
}

export class StoryError extends Error {
  constructor(public issues: StoryIssue[]) {
    super(`Story failed validation: ${issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`);
    this.name = "StoryError";
  }
}

/** Parse untrusted model output. Tolerates code fences and prose around the JSON object. */
export function parseStory(raw: unknown, cast: CastMember[]): Story {
  let value = raw;
  if (typeof raw === "string") {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) throw new StoryError([{ path: "$", message: "No JSON object in the response" }]);
    try {
      value = JSON.parse(raw.slice(start, end + 1));
    } catch (e) {
      throw new StoryError([{ path: "$", message: `Invalid JSON: ${(e as Error).message}` }]);
    }
  }
  const parsed = comedyStorySchema.safeParse(value);
  if (!parsed.success) throw new StoryError(parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })));
  const issues = checkStory(parsed.data, cast);
  if (issues.length) throw new StoryError(issues);
  return parsed.data;
}

/** Stable id for a beat, used to key audio. */
export const beatId = (scene: number, beat: number) => `s${scene}b${beat}`;

// ---------------------------------------------------------------- originality

const STOP = new Set("a an and the of to in on for with is are was be it his her their he she they who that this but when by from as at into gets get after before every whole one day while then their them about over only just how what why has have had been will can not all out up down very ka ki ke hai ko se aur اور میں ہیں نہیں بھی لیے ساتھ کیا تھا تھی والا والی".split(" "));
function tokens(s: string): Set<string> {
  return new Set(s.toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, "")));
}

/** 0..1 overlap between two ideas. Uses the smaller set so a short retelling still scores high. */
export function similarity(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  if (A.size < 3 || B.size < 3) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  let hit = 0;
  for (const w of A) if (B.has(w)) hit++;
  return hit / Math.min(A.size, B.size);
}

export const SIMILARITY_LIMIT = 0.6;

export function findRepeat<T extends { title: string; summary: string }>(story: Pick<Story, "title" | "summary">, past: T[], ignore: string[] = []): T | null {
  // Recurring character names would otherwise count as overlap between unrelated stories.
  const clean = (s: string) => ignore.reduce((acc, n) => acc.replaceAll(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " "), s);
  const me = clean(`${story.title} ${story.summary}`);
  return past.find((p) => p.title.trim().toLowerCase() === story.title.trim().toLowerCase() || similarity(me, clean(`${p.title} ${p.summary}`)) >= SIMILARITY_LIMIT) ?? null;
}
