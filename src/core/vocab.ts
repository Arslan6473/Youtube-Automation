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
