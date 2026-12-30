import { z } from "zod";
import type { CastMember } from "./characters";
import { checkStory, graphicSchema, storySchema, StoryError, type Story, type StoryIssue } from "./story";
import { GRAPHIC_ICONS, LANGUAGE_LABELS, MUSIC_MOODS, TECH_TOPIC_LABELS, TECH_TOPICS, type Language, type TechTopic } from "./vocab";

/**
 * The tech channel's narrated motion-graphics explainer. The writer returns this small shape; `explainerToStory`
 * turns it into a normal `Story` spoken by one virtual cast member, so voices, timeline, storage and upload work unchanged.
 */
const text = (max: number) => z.string().trim().min(1).max(max);

export const explainerSchema = z.object({
  title: text(90),
  summary: text(500),
  topic: z.enum(TECH_TOPICS),
  hook: text(200),
  musicMood: z.enum(MUSIC_MOODS),
  scenes: z.array(z.object({
    graphic: graphicSchema,
    lines: z.array(z.object({ text: text(160), pauseAfterMs: z.number().int().min(0).max(1500) })).min(1).max(4),
  })).min(3).max(6),
  metadata: z.object({
    description: text(600),
    tags: z.array(text(30)).min(3).max(15),
    hashtags: z.array(text(30)).min(1).max(6),
  }),
});
export type Explainer = z.infer<typeof explainerSchema>;

export type ExplainerRequest = { topic: TechTopic; language: Language; durationSec: number; premise?: string; recent: { title: string; summary: string }[]; seed: number };

export const NARRATOR = "narrator";

/** The voice of every explainer. Never drawn, so the appearance is a neutral placeholder that only satisfies the cast shape. */
export function narratorCast(language: Language): CastMember {
  return {
    slug: NARRATOR, name: "Narrator",
    personality: `Calm, friendly explainer who makes technology simple. Speaks ${LANGUAGE_LABELS[language]}.`,
    description: "Off-screen narrator. Never shown.",
    appearance: { species: "human", skinColor: "#c98d5f", hairStyle: "none", hairColor: "#2a1a14", outfit: "tshirt", topColor: "#2463eb", accentColor: "#ffd166", bottomColor: "#2f4b7c", shoeColor: "#1d1d1f", accessories: [], proportions: { height: 1, width: 1, head: 1, eyes: 1 } },
    voice: { kokoroVoice: "am_puck", geminiVoice: "Charon", pitch: 1, speed: 1 },
  };
}

/** A tech topic not used in `used` (the channel's latest episode categories), or any topic when all were used. */
export function pickTopic(used: string[], n: number): TechTopic {
  const fresh = TECH_TOPICS.filter((t) => !used.includes(t)), pool = fresh.length ? fresh : TECH_TOPICS;
  return pool[Math.abs(Math.floor(n)) % pool.length]!;
}

const LANGUAGE_RULES: Record<Language, string> = {
  en: "Write the narration, the hook and every graphic heading and label in clear spoken English.",
  hinglish: "Write the narration, the hook and every graphic heading and label in casual Roman-script Urdu/Hinglish with Latin letters only.",
  hi: "Write the narration, the hook and every graphic heading and label in natural conversational Hindi using Devanagari script.",
  ur: [
    "Write every narration line, the hook and every graphic heading and label in Urdu script (Perso-Arabic letters as used in Pakistan, ready for Nastaliq). Never use Roman letters or Devanagari in them.",
    "Use natural spoken Urdu, the way a friendly teacher talks to a teenager: short, warm and simple, not formal or bookish.",
    "English tech words (وائی فائی، موبائل، انٹرنیٹ، ڈیٹا، پاس ورڈ) are fine but are written in Urdu script.",
    "Use Urdu punctuation: ۔ to end a sentence, ، for a comma, ؟ for a question.",
    "Only stat may use Western digits and a Latin unit, such as 2.4 GHz.",
  ].join(" "),
};

// Rotating angles keep explainers on one topic from all sounding alike.
const ANGLES = ["a myth most people believe, then the truth", "what happens inside in one second", "a comparison with something every home has", "the surprising number behind it", "a step-by-step journey from start to finish", "why it was designed this way", "a simple habit that makes it work better", "what would happen without it"];

export function explainerJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(explainerSchema, { io: "input", target: "draft-7" }) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export function buildExplainerPrompt(r: ExplainerRequest): { system: string; user: string } {
  const words = Math.round((r.durationSec - 4) * 2.3);
  const system = `You write narrated motion-graphics tech explainer Shorts. You return one JSON object and nothing else.

EXPLAINER
- A narrator explains ONE idea from the topic to a curious Pakistani teenager. No characters and no people appear on screen.
- The first line is a question or a surprising fact that makes a viewer stop scrolling within 3 seconds. Under 12 words, no greetings.
- 3 to 6 scenes that build the idea step by step. Each scene has 1 to 4 narration lines of 4 to 16 words, one thought per line.
- The last line sums the idea up in one memorable sentence.
- Facts must be accurate and timeless: no prices, no release dates, no "latest model", nothing that will go out of date.
- No money, investing, crypto, trading or loans, and no health or medical advice. No real people, politics, religion or brand names.
- The idea must be original, not a repeat of the episodes listed as already published.

GRAPHICS (one per scene)
- layout: hero (one big icon), steps (a sequence), compare (two sides), cycle (a loop), stat (one big number), list (short points).
- heading and labels are on-screen text of 1 to 4 words each, in the episode language. Give as many labels as the layout needs: steps and cycle 2 to 4, compare 2, list 2 to 4, hero and stat 0 or 1.
- icons: 1 to 4 ids, only from this list: ${GRAPHIC_ICONS.join(", ")}.
- stat: only a real, well-known number with its unit (at most 12 characters), otherwise null.
- accent: one colour per scene; vary it between scenes.
- pauseAfterMs: 150-400 between lines, 500-900 before the closing line.

ENGLISH FIELDS
- Whatever language the narration is in, title, summary, metadata.description, tags and hashtags are always in plain English (Latin letters). The title may name the language, for example "| Urdu Tech".
- metadata.description is 1-2 inviting sentences without hashtags. Hashtags start with #.

Reply with JSON matching this schema:
${JSON.stringify(explainerJsonSchema())}`;

  const recent = r.recent.slice(0, 40).map((e) => `- ${e.title}: ${e.summary.slice(0, 140)}`).join("\n");
  const user = `Write one explainer.
Topic: ${TECH_TOPIC_LABELS[r.topic]} (topic value "${r.topic}")
Language value: "${r.language}". ${LANGUAGE_RULES[r.language]}
Target running time: ${r.durationSec} seconds, so about ${words} spoken words in total.
${r.premise ? `Idea requested by the channel owner: ${r.premise}` : `Angle (use it loosely): ${ANGLES[Math.abs(r.seed) % ANGLES.length]}.`}
${recent ? `\nALREADY PUBLISHED. Do not explain these ideas again:\n${recent}` : ""}`;
  return { system, user };
}

export function buildExplainerRepairPrompt(issues: StoryIssue[]): string {
  return `That JSON was rejected:\n${issues.map((i) => `- ${i.path}: ${i.message}`).join("\n")}\nReturn the complete corrected JSON object. Keep the facts accurate.`;
}

/** The explainer as a normal story: one off-screen narrator speaks every line, and each scene carries its graphic. */
export function explainerToStory(e: Explainer, r: ExplainerRequest): Story {
  const scenes: Story["scenes"] = e.scenes.map((s) => ({
    background: "office", backgroundDescription: "motion graphics", description: s.graphic.heading, transition: "slide",
    camera: { move: "static", focus: null },
    staging: [{ character: NARRATOR, position: "offscreen_left", facing: "right", expression: "neutral" }],
    beats: s.lines.map((l) => ({ text: l.text, character: NARRATOR, expression: "neutral", action: "idle", moveTo: null, sfx: null, pauseAfterMs: l.pauseAfterMs })),
    graphic: s.graphic,
  }));
  const last = e.scenes.at(-1)!.lines.at(-1)!.text;
  return {
    title: e.title, summary: e.summary, category: r.topic, language: r.language, durationSec: r.durationSec, hook: e.hook, punchline: last,
    musicMood: e.musicMood, characters: [NARRATOR], scenes, metadata: e.metadata,
  };
}

const zodIssues = (issues: { path: PropertyKey[]; message: string }[]) => issues.slice(0, 20).map((i) => ({ path: i.path.map(String).join("."), message: i.message }));

/** Parse untrusted model output (same tolerance as `parseStory`), validate it as an explainer, then as a story. */
export function parseExplainer(raw: unknown, r: ExplainerRequest): Story {
  let value = raw;
  if (typeof raw === "string") {
    const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) throw new StoryError([{ path: "$", message: "No JSON object in the response" }]);
    try { value = JSON.parse(raw.slice(start, end + 1)); } catch (e) { throw new StoryError([{ path: "$", message: `Invalid JSON: ${(e as Error).message}` }]); }
  }
  const parsed = explainerSchema.safeParse(value);
  if (!parsed.success) throw new StoryError(zodIssues(parsed.error.issues));
  const story = storySchema.safeParse(explainerToStory(parsed.data, r));
  if (!story.success) throw new StoryError(zodIssues(story.error.issues));
  // Story paths name beats; the writer only knows lines, which map one to one.
  const issues = checkStory(story.data, [narratorCast(r.language)]).map((i) => ({ ...i, path: i.path.replace(/\.beats\[/g, ".lines[") }));
  if (issues.length) throw new StoryError(issues);
  return story.data;
}
