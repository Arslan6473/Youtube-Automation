/** Closed vocabularies shared by the AI prompt, the validators and the animation engine. */

export const CATEGORIES = [
  "everyday", "office", "friends", "family", "animals", "school", "superhero", "desi", "unexpected", "absurd",
] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABELS: Record<Category, string> = {
  everyday: "Everyday relatable", office: "Office comedy", friends: "Friends arguing", family: "Family comedy",
  animals: "Funny animals", school: "School comedy", superhero: "Superhero fails", desi: "Desi comedy",
  unexpected: "Unexpected situations", absurd: "Absurd comedy",
};

/** Topics of the tech explainer channel. A tech episode's `category` holds one of these. */
export const TECH_TOPICS = ["how_it_works", "gadgets", "internet", "ai", "phone_tips", "online_safety", "space_tech", "future_tech"] as const;
export type TechTopic = (typeof TECH_TOPICS)[number];
export const TECH_TOPIC_LABELS: Record<TechTopic, string> = {
  how_it_works: "How things work", gadgets: "Gadgets explained", internet: "How the internet works", ai: "AI explained",
  phone_tips: "Phone tips", online_safety: "Online safety", space_tech: "Space technology", future_tech: "Future technology",
};
export const isTechTopic = (v: unknown): v is TechTopic => (TECH_TOPICS as readonly unknown[]).includes(v);
/** The label of an episode or channel category: a comedy category, a tech topic or "mix". Unknown ids are shown as they are. */
export const categoryLabel = (c: string): string => c === "mix" ? "Surprise me" : isTechTopic(c) ? TECH_TOPIC_LABELS[c] : (CATEGORY_LABELS as Record<string, string>)[c] ?? c;

/** Motion-graphic layouts of an explainer scene. */
export const GRAPHIC_LAYOUTS = ["hero", "steps", "compare", "cycle", "stat", "list"] as const;
export type GraphicLayout = (typeof GRAPHIC_LAYOUTS)[number];
/** Object-only icons (never people) the explainer may show. */
export const GRAPHIC_ICONS = [
  "smartphone", "laptop", "cpu", "wifi", "cloud", "battery", "lock", "key", "camera", "globe", "signal", "settings", "lightbulb", "zap", "satellite", "server",
  "database", "mouse", "keyboard", "headphones", "watch", "rocket", "shield", "eye", "bug", "code", "chart", "clock", "antenna", "gamepad", "monitor", "router",
] as const;
export type GraphicIcon = (typeof GRAPHIC_ICONS)[number];
export const ACCENTS = ["blue", "green", "orange", "pink", "purple", "teal"] as const;
export type Accent = (typeof ACCENTS)[number];

export const LANGUAGES = ["en", "hinglish", "hi", "ur"] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_LABELS: Record<Language, string> = {
  en: "English", hinglish: "Roman Urdu / Hinglish", hi: "Hindi (Devanagari)", ur: "Urdu (اردو)",
};

export const EXPRESSIONS = [
  "neutral", "happy", "laughing", "sad", "crying", "angry", "surprised", "smug", "confused", "scared",
] as const;
export type Expression = (typeof EXPRESSIONS)[number];

export const ACTIONS = [
  "idle", "talk", "walk", "run", "jump", "laugh", "cry", "angry", "gasp", "point", "wave", "shrug", "facepalm", "dance", "faint",
] as const;
export type Action = (typeof ACTIONS)[number];

export const BACKGROUNDS = [
  "living_room", "kitchen", "bedroom", "office", "classroom", "street", "park", "shop", "cafe", "rooftop_night", "bus_stop", "gym",
] as const;
export type Background = (typeof BACKGROUNDS)[number];

export const POSITIONS = ["far_left", "left", "center", "right", "far_right", "offscreen_left", "offscreen_right"] as const;
export type Position = (typeof POSITIONS)[number];

export const CAMERA_MOVES = ["static", "zoom_in", "zoom_out", "pan_left", "pan_right", "shake", "punch_in"] as const;
export type CameraMove = (typeof CAMERA_MOVES)[number];

export const TRANSITIONS = ["cut", "fade", "slide", "wipe", "iris"] as const;
export type Transition = (typeof TRANSITIONS)[number];

export const SFX = [
  "pop", "boing", "whoosh", "thud", "crash", "ding", "buzzer", "drumroll", "rimshot", "slide_whistle", "sad_trombone", "record_scratch", "gasp_sting", "tada", "phone_ring", "splat",
] as const;
export type Sfx = (typeof SFX)[number];

export const MUSIC_MOODS = ["bouncy", "sneaky", "dramatic", "chill", "heroic", "desi_groove"] as const;
export type MusicMood = (typeof MUSIC_MOODS)[number];

export const VIDEO = { width: 1080, height: 1920, fps: 30, minSec: 30, maxSec: 60 } as const;
