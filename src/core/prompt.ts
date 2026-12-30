import { z } from "zod";
import type { CastMember } from "./characters";
import { comedyStorySchema, type StoryIssue } from "./story";
import { CATEGORY_LABELS, type Category, type Language } from "./vocab";

export type StoryRequest = {
  category: Category;
  language: Language;
  durationSec: number;
  cast: CastMember[];
  premise?: string;
  recent: { title: string; summary: string }[];
  seed: number;
};

const LANGUAGE_RULES: Record<Language, string> = {
  en: "Write dialogue in natural spoken English.",
  hinglish: "Write dialogue in casual Roman-script Urdu/Hinglish mixed with English, the way friends text each other. Use Latin letters only.",
  hi: "Write dialogue in natural conversational Hindi using Devanagari script.",
  ur: [
    "Write every spoken line, the hook and the punchline in Urdu script (Perso-Arabic letters as used in Pakistan, ready for Nastaliq). Never use Roman letters or Devanagari in them.",
    "Use natural spoken Urdu, the way a family in Lahore or Karachi talks at home: short, warm and casual, not formal or bookish. Everyday English loanwords (فون، آفس، وائی فائی) are fine, written in Urdu script.",
    "Use Urdu punctuation: ۔ to end a sentence, ، for a comma, ؟ for a question.",
    "Inside dialogue, call the characters by their cast names written in Urdu script. The character fields stay the slugs.",
    "But title, summary, metadata.description, tags and hashtags are in plain English with Latin letters, never Urdu script; the title may end with | Urdu Cartoon. Tags include English search keywords such as urdu cartoon or funny cartoon.",
    "Scene descriptions and backgroundDescription stay in English; they are never shown.",
  ].join(" "),
};

// Random constraints push the model away from its favourite premises.
const ENGINES = ["a tiny lie that snowballs", "taking an instruction too literally", "a role reversal", "a secret everyone already knows", "a negotiation over something worthless", "an expert who is clearly not an expert", "a plan that works too well", "a misunderstanding about one word", "a competition nobody asked for", "technology being too honest", "a rule enforced at the worst moment", "an apology that makes it worse"];
const OBJECTS = ["a suspicious lunchbox", "the last samosa", "a phone at 1% battery", "a broken umbrella", "an unread group chat", "a discount coupon", "a wifi password", "a birthday cake", "a missing sock", "an elevator", "a houseplant", "a parking spot", "a smart speaker", "a gym membership", "a wedding invitation", "a remote control"];

// YouTube refuses to monetize "characters put in the same situation over and over again with the same outcome",
// so the kind of ending rotates as well as the premise.
const ENDINGS = ["the troublemaker's plan works, for a completely wrong reason", "the sensible character is the one left embarrassed", "two rivals both lose to a third character", "a warm, kind moment followed by one last joke", "the problem solves itself and everyone takes the credit", "the smallest or quietest character wins", "the whole conflict turns out never to have been real", "the first line comes back as the punchline", "everyone gets exactly what they asked for, and regrets it", "the two rivals team up against something sillier"];

export function pickSpark(seed: number) {
  return { engine: ENGINES[seed % ENGINES.length]!, object: OBJECTS[Math.floor(seed / ENGINES.length) % OBJECTS.length]!, ending: ENDINGS[Math.floor(seed / (ENGINES.length * OBJECTS.length)) % ENDINGS.length]! };
}

export function storyJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(comedyStorySchema, { io: "input", target: "draft-7" }) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export function buildStoryPrompt(r: StoryRequest): { system: string; user: string } {
  const words = Math.round((r.durationSec - 6) * 2.35);
  const spark = pickSpark(r.seed);
  const system = `You write and direct 2D cartoon comedy Shorts. You return one JSON object and nothing else.

COMEDY
- The first line starts mid-conflict and makes a viewer stop scrolling within 3 seconds. No greetings, no scene-setting.
- Every line raises the stakes or lands a joke. Cut filler.
- Characters want opposite things. Jokes come from who they are.
- The ending is a twist the audience did not see coming but that makes sense in hindsight. The last spoken line is the punchline.
- Suitable for a broad audience: no slurs, sexual content, politics, religion, real people, brands or copyrighted characters. Never mock ethnicity, disability or body size.
- The story must be original, not a known joke or meme.
- Personalities are tendencies, not fixed outcomes. Who wins, who loses and how it ends must change from episode to episode. Never repeat the same character failing the same way as in the episodes listed as already published.
- Nothing distressing: no one, especially a child or an animal, is hurt, in real danger, crying in pain or frightened for shock value. Slapstick stays harmless and cartoonish.
- No real medical, legal, financial or political advice, and no character presented as a real expert on those subjects. Bad advice is only ever about silly everyday things.

DIRECTION
- Vertical frame. At most 3 characters visible at once. Give each a different position.
- Lines are 3 to 14 words. One thought per line.
- Let the body act: choose expression and action for each beat, and use silent beats (text null) for reactions and physical gags.
- A character entering starts at an offscreen position and uses moveTo with action walk or run.
- pauseAfterMs: 100-250 for fast banter, 500-900 before a punchline.
- Use sfx only where it sells a joke, 3 to 8 in total.
- camera.focus is the slug of the character that matters most, or null.
- Whatever language the dialogue is in, title, summary, metadata.description, tags and hashtags are always in plain English (Latin letters). The title may name the language, for example "| Urdu Cartoon".
- metadata.description is 1-2 inviting sentences without hashtags. Hashtags start with #.

Reply with JSON matching this schema:
${JSON.stringify(storyJsonSchema())}`;

  const castText = r.cast.map((c) => `- ${c.slug} (${c.name}): ${c.personality} Looks: ${c.description}`).join("\n");
  const recent = r.recent.slice(0, 40).map((e) => `- ${e.title}: ${e.summary.slice(0, 140)}`).join("\n");
  const user = `Write one episode.
Category: ${CATEGORY_LABELS[r.category]} (category value "${r.category}")
Language value: "${r.language}". ${LANGUAGE_RULES[r.language]}
Target running time: ${r.durationSec} seconds, so about ${words} spoken words in total across 2 to 4 scenes.
${r.premise ? `Premise requested by the channel owner: ${r.premise}` : `Spark (use it loosely): ${spark.engine}, involving ${spark.object}.`}
Kind of ending for this episode: ${spark.ending}.

CAST. Use 2 or 3 of these, refer to them by slug, and stay true to their personalities:
${castText}
${recent ? `\nALREADY PUBLISHED. Do not reuse these premises, settings plus conflict, or punchlines:\n${recent}` : ""}`;
  return { system, user };
}

export function buildRepairPrompt(issues: StoryIssue[]): string {
  return `That JSON was rejected:\n${issues.map((i) => `- ${i.path}: ${i.message}`).join("\n")}\nReturn the complete corrected JSON object. Keep the jokes.`;
}
