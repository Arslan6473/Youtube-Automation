import { z } from "zod";

export const SPECIES = ["human", "cat", "dog", "goat"] as const;
export const HAIR_STYLES = ["none", "short", "spiky", "curly", "long", "bun", "ponytail", "side_part", "mohawk"] as const;
export const OUTFITS = ["tshirt", "hoodie", "shirt_tie", "kurta", "dress", "hero_suit", "school_uniform", "apron"] as const;
export const ACCESSORIES = ["glasses", "sunglasses", "moustache", "beard", "cap", "cape", "dupatta", "headphones", "bow"] as const;
/** The English voices shipped with the Kokoro-82M browser build. */
export const KOKORO_VOICES = [
  "af_heart", "af_bella", "af_nicole", "af_sarah", "af_sky", "af_kore", "af_aoede", "af_nova", "am_adam", "am_michael", "am_fenrir",
  "am_puck", "am_echo", "am_eric", "am_liam", "am_onyx", "am_santa", "bf_emma", "bf_isabella", "bf_alice", "bf_lily", "bm_george", "bm_fable", "bm_lewis", "bm_daniel",
] as const;
export const GEMINI_VOICES = [
  "Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede", "Callirrhoe", "Autonoe", "Enceladus", "Iapetus", "Umbriel",
  "Algieba", "Despina", "Erinome", "Algenib", "Rasalgethi", "Laomedeia", "Achernar", "Alnilam", "Schedar", "Gacrux", "Pulcherrima",
  "Achird", "Zubenelgenubi", "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat",
] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex colour");
const ratio = (min: number, max: number) => z.number().min(min).max(max);

export const appearanceSchema = z.object({
  species: z.enum(SPECIES),
  skinColor: hex,
  hairStyle: z.enum(HAIR_STYLES),
  hairColor: hex,
  outfit: z.enum(OUTFITS),
  topColor: hex,
  accentColor: hex,
  bottomColor: hex,
  shoeColor: hex,
  accessories: z.array(z.enum(ACCESSORIES)).max(4),
  proportions: z.object({ height: ratio(0.6, 1.25), width: ratio(0.75, 1.45), head: ratio(0.8, 1.35), eyes: ratio(0.7, 1.4) }),
});
export type Appearance = z.infer<typeof appearanceSchema>;

export const voiceSchema = z.object({
  kokoroVoice: z.enum(KOKORO_VOICES),
  geminiVoice: z.enum(GEMINI_VOICES),
  /** Playback pitch multiplier. Duration is preserved by synthesising slower or faster first. */
  pitch: ratio(0.7, 1.6),
  speed: ratio(0.75, 1.35),
});
export type VoiceProfile = z.infer<typeof voiceSchema>;

export const characterInputSchema = z.object({
  slug: z.string().regex(/^[a-z][a-z0-9_]{1,23}$/, "Lowercase letters, digits and underscores, starting with a letter"),
  name: z.string().trim().min(1).max(30),
  personality: z.string().trim().min(10).max(400),
  description: z.string().trim().min(5).max(400),
  appearance: appearanceSchema,
  voice: voiceSchema,
  active: z.boolean().default(true),
});
export type CharacterInput = z.infer<typeof characterInputSchema>;

/** What the engine and the story writer need to know about a character. */
export type CastMember = Omit<CharacterInput, "active">;

type Preset = CharacterInput;
const preset = (p: Omit<Preset, "active">): Preset => ({ ...p, active: true });

export const PRESET_CHARACTERS: Preset[] = [
  preset({
    slug: "bilal", name: "Bilal", personality: "Overconfident schemer full of genius shortcuts. Sometimes they backfire, sometimes they work for the wrong reason. Never admits fault.",
    description: "Lanky guy in his twenties with spiky hair and an orange hoodie.",
    appearance: { species: "human", skinColor: "#c98d5f", hairStyle: "spiky", hairColor: "#2a1a14", outfit: "hoodie", topColor: "#f47b20", accentColor: "#ffd166", bottomColor: "#2f4b7c", shoeColor: "#f4f1ea", accessories: [], proportions: { height: 1.05, width: 0.9, head: 1, eyes: 1.05 } },
    voice: { kokoroVoice: "am_puck", geminiVoice: "Puck", pitch: 1.06, speed: 1.1 },
  }),
  preset({
    slug: "sana", name: "Sana", personality: "Razor-sharp and sarcastic. The only sane person in the room, and tired of it. Lives for the perfect comeback.",
    description: "Young woman with a ponytail, round glasses and a teal kurta.",
    appearance: { species: "human", skinColor: "#e0a878", hairStyle: "ponytail", hairColor: "#3b1f1a", outfit: "kurta", topColor: "#12a594", accentColor: "#ffe29a", bottomColor: "#f3ede2", shoeColor: "#8a4b2a", accessories: ["glasses"], proportions: { height: 0.97, width: 0.88, head: 1.02, eyes: 1.1 } },
    voice: { kokoroVoice: "af_bella", geminiVoice: "Leda", pitch: 1.03, speed: 1.08 },
  }),
  preset({
    slug: "uncle_rafiq", name: "Uncle Rafiq", personality: "Gives wildly wrong advice with total certainty. Haggles over everything. Every story begins with 'in my day'.",
    description: "Round, moustached uncle in a mustard kurta.",
    appearance: { species: "human", skinColor: "#b97a4b", hairStyle: "side_part", hairColor: "#54504c", outfit: "kurta", topColor: "#d8a122", accentColor: "#7a3b10", bottomColor: "#f5efe0", shoeColor: "#4a2c17", accessories: ["moustache"], proportions: { height: 0.95, width: 1.38, head: 1.05, eyes: 0.88 } },
    voice: { kokoroVoice: "bm_george", geminiVoice: "Algenib", pitch: 0.9, speed: 1 },
  }),
  preset({
    slug: "ammi", name: "Ammi", personality: "Loving, dramatic and terrifying. Solves every problem with food or guilt. Knows everything before you say it.",
    description: "Mother with a tidy bun, a plum dress and a pink dupatta.",
    appearance: { species: "human", skinColor: "#d39a6a", hairStyle: "bun", hairColor: "#2b1b18", outfit: "dress", topColor: "#7d3c98", accentColor: "#f7a1c4", bottomColor: "#7d3c98", shoeColor: "#c0392b", accessories: ["dupatta"], proportions: { height: 0.9, width: 1.12, head: 1.05, eyes: 1 } },
    voice: { kokoroVoice: "bf_emma", geminiVoice: "Gacrux", pitch: 0.98, speed: 1.06 },
  }),
  preset({
    slug: "zoya", name: "Zoya", personality: "Eight-year-old genius who negotiates like a lawyer and asks questions no adult can answer.",
    description: "Tiny schoolgirl with curly hair and a yellow bow.",
    appearance: { species: "human", skinColor: "#d9a074", hairStyle: "curly", hairColor: "#4a2818", outfit: "school_uniform", topColor: "#ffffff", accentColor: "#e63946", bottomColor: "#27407a", shoeColor: "#1d1d1f", accessories: ["bow"], proportions: { height: 0.66, width: 0.85, head: 1.25, eyes: 1.25 } },
    voice: { kokoroVoice: "af_sky", geminiVoice: "Zephyr", pitch: 1.3, speed: 1.05 },
  }),
  preset({
    slug: "mr_whiskers", name: "Mr. Whiskers", personality: "A cat who believes he owns the building and treats humans as underperforming staff. Deadpan and petty.",
    description: "Smug grey cat wearing a shirt and tie.",
    appearance: { species: "cat", skinColor: "#8f98a8", hairStyle: "none", hairColor: "#5f6878", outfit: "shirt_tie", topColor: "#f7f7fb", accentColor: "#c1121f", bottomColor: "#3a3f58", shoeColor: "#22242e", accessories: [], proportions: { height: 0.72, width: 1, head: 1.22, eyes: 1.2 } },
    voice: { kokoroVoice: "bm_fable", geminiVoice: "Charon", pitch: 1.12, speed: 0.98 },
  }),
  preset({
    slug: "captain_oops", name: "Captain Oops", personality: "Self-declared superhero with no powers and endless enthusiasm. His rescues rarely go to plan, but now and then he saves the day by accident.",
    description: "Barrel-chested hero in a blue suit with a red cape.",
    appearance: { species: "human", skinColor: "#e8b58c", hairStyle: "side_part", hairColor: "#1f2430", outfit: "hero_suit", topColor: "#2463eb", accentColor: "#ffcf33", bottomColor: "#2463eb", shoeColor: "#d7263d", accessories: ["cape"], proportions: { height: 1.12, width: 1.22, head: 0.92, eyes: 0.95 } },
    voice: { kokoroVoice: "am_fenrir", geminiVoice: "Fenrir", pitch: 0.94, speed: 1.06 },
  }),
];
