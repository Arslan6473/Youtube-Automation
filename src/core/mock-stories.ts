import type { CastMember } from "./characters";
import type { Explainer, ExplainerRequest } from "./explainer";
import type { StoryRequest } from "./prompt";
import type { Beat, Scene, Story } from "./story";
import type { Background, Position } from "./vocab";

/** Hand-written scripts for local development and tests. Never offered in production. */
type Line = [who: 0 | 1, text: string | null, opts?: Partial<Omit<Beat, "character" | "text">>];
const beats = (cast: CastMember[], lines: Line[]): Beat[] =>
  lines.map(([who, text, o]) => ({ character: cast[who]!.slug, text, expression: "neutral", action: text ? "talk" : "idle", moveTo: null, sfx: null, pauseAfterMs: 180, ...o }));

function scene(cast: CastMember[], background: Background, description: string, at: [Position, Position], lines: Line[], extra: Partial<Scene> = {}): Scene {
  return {
    background, backgroundDescription: description, description, transition: "slide", camera: { move: "zoom_in", focus: cast[0]!.slug },
    staging: [
      { character: cast[0]!.slug, position: at[0], facing: "right", expression: "neutral" },
      { character: cast[1]!.slug, position: at[1], facing: "left", expression: "neutral" },
    ],
    beats: beats(cast, lines), ...extra,
  };
}

type Template = (c: CastMember[], r: StoryRequest) => Omit<Story, "category" | "language" | "durationSec" | "characters">;

const plant: Template = (c) => ({
  title: "The Plant Was Fake All Along",
  summary: `${c[0]!.name} proudly waters a houseplant for a year, and ${c[1]!.name} discovers it is plastic.`,
  hook: "Nobody breathe near my plant!", punchline: "The real plant was the one used as a doorstop.", musicMood: "bouncy",
  scenes: [
    scene(c, "living_room", "A tidy living room with one very shiny plant", ["left", "right"], [
      [0, "Nobody breathe near my plant!", { expression: "angry", action: "point", sfx: "record_scratch" }],
      [1, "You have been whispering to it since breakfast.", { expression: "confused" }],
      [0, "One whole year and not a single leaf has fallen.", { expression: "smug" }],
      [1, "Not one leaf. In a whole year.", { expression: "confused", pauseAfterMs: 500 }],
      [0, "I have a gift. Plants respect me.", { expression: "happy", action: "wave", sfx: "ding" }],
    ], { transition: "cut" }),
    scene(c, "living_room", "Closer on the plant and its label", ["left", "right"], [
      [1, "Why does the leaf say made in a factory?", { expression: "surprised", action: "point", pauseAfterMs: 600 }],
      [0, "That is its surname.", { expression: "scared" }],
      [1, "You have been watering plastic for a year.", { expression: "laughing", action: "laugh", sfx: "rimshot" }],
      [0, "Then who has been drinking the water?", { expression: "scared", action: "gasp", sfx: "gasp_sting", pauseAfterMs: 700 }],
      [1, "The carpet. The carpet is growing mushrooms.", { expression: "surprised" }],
      [0, null, { expression: "crying", action: "facepalm", sfx: "sad_trombone" }],
      [1, "So where is the real plant I gave you?", { expression: "angry" }],
      [0, "Oh, that ugly thing? It is holding the door open.", { expression: "smug", action: "shrug", sfx: "boing", pauseAfterMs: 500 }],
    ], { camera: { move: "punch_in", focus: c[1]!.slug } }),
  ],
  metadata: { description: "He gave that plant a year of his life. It gave him mushrooms.", tags: ["funny cartoon", "plant", "relatable"], hashtags: ["#Shorts", "#Cartoon", "#Comedy"] },
});

const battery: Template = (c) => ({
  title: "One Percent Battery, Zero Percent Dignity",
  summary: `${c[0]!.name} has one percent phone battery and must choose the final call. ${c[1]!.name} watches it go wrong.`,
  hook: "One percent! Nobody move!", punchline: "The charger was in the hand the entire time.", musicMood: "dramatic",
  scenes: [
    scene(c, "bus_stop", "A lonely bus stop at dusk", ["left", "right"], [
      [0, "One percent! Nobody move!", { expression: "scared", action: "gasp", sfx: "drumroll" }],
      [1, "It is a phone. Not a bomb.", { expression: "confused" }],
      [0, "I get one final call. I must choose wisely.", { expression: "sad" }],
      [1, "Call a taxi. We have been here two hours.", { expression: "angry", action: "point" }],
      [0, "No. I am calling to check if my food order is crispy.", { expression: "smug", pauseAfterMs: 400 }],
    ], { transition: "cut" }),
    scene(c, "street", "The same street, now darker", ["center", "far_right"], [
      [0, "Hello? Is it crispy? Hello?", { expression: "happy", sfx: "phone_ring" }],
      [0, null, { expression: "crying", action: "faint", sfx: "thud" }],
      [1, "Was it crispy?", { expression: "neutral", pauseAfterMs: 500 }],
      [0, "They said please hold.", { expression: "crying", action: "cry" }],
      [1, "What is that cable in your hand?", { expression: "confused", action: "point", pauseAfterMs: 700 }],
      [0, "This? This is my charger. Why?", { expression: "confused", sfx: "record_scratch", pauseAfterMs: 600 }],
      [1, "And what is that socket you are leaning on?", { expression: "angry" }],
      [0, "Decoration. Obviously. Who puts electricity on a wall?", { expression: "smug", action: "shrug", sfx: "boing" }],
    ], { transition: "fade", camera: { move: "zoom_in", focus: c[0]!.slug } }),
  ],
  metadata: { description: "One phone call left. Absolutely the wrong one.", tags: ["phone battery", "funny cartoon", "comedy"], hashtags: ["#Shorts", "#Funny"] },
});

const gym: Template = (c) => ({
  title: "Day One At The Gym Ended Quickly",
  summary: `${c[0]!.name} coaches ${c[1]!.name} at the gym and is defeated by a water bottle.`,
  hook: "I have not skipped a workout since this morning.", punchline: "The trainer needed a trainer for the bottle.", musicMood: "heroic",
  scenes: [
    scene(c, "gym", "A bright gym with racks of weights", ["offscreen_left", "right"], [
      [0, "Move aside! A professional is here!", { expression: "smug", action: "run", moveTo: "left", sfx: "whoosh" }],
      [1, "You joined the gym eleven minutes ago.", { expression: "confused" }],
      [0, "And I have not skipped a workout since.", { expression: "happy", action: "dance", sfx: "tada" }],
      [1, "Fine, professional. What do we lift first?", { expression: "neutral" }],
      [0, "We begin with the most important muscle. Confidence.", { expression: "smug", action: "point", pauseAfterMs: 450 }],
      [1, "That is not a muscle.", { expression: "angry" }],
    ], { transition: "cut" }),
    scene(c, "gym", "Beside the heaviest barbell in the room", ["left", "right"], [
      [0, "Watch and learn. I will now open this bottle.", { expression: "happy", sfx: "drumroll" }],
      [0, null, { expression: "angry", action: "angry" }],
      [0, "It is locked. Someone locked the water.", { expression: "crying", action: "cry" }],
      [1, null, { expression: "smug", action: "point", sfx: "pop" }],
      [1, "It opened with two fingers.", { expression: "smug", pauseAfterMs: 500 }],
      [0, "I loosened it for you.", { expression: "surprised" }],
      [1, "Great. Tomorrow we train you for the lid of the lunchbox.", { expression: "laughing", action: "laugh", sfx: "rimshot" }],
    ], { transition: "wipe", camera: { move: "punch_in", focus: c[0]!.slug } }),
  ],
  metadata: { description: "Every champion has a first enemy. This one came with a cap.", tags: ["gym fail", "funny cartoon", "workout"], hashtags: ["#Shorts", "#GymHumor"] },
});

export const MOCK_TEMPLATES = [plant, battery, gym];

/** The plant story in Urdu script, for Urdu channels in development and tests. */
const urduPlant: Template = (c) => ({
  title: "The Plant Was Fake All Along | Urdu Cartoon",
  summary: "A plant is watered for a whole year before anyone notices it is plastic.",
  hook: "خبردار! کوئی میرے پودے کے پاس سانس نہ لے۔", punchline: "اصلی پودا دروازہ روکنے کے کام آ رہا تھا۔", musicMood: "desi_groove",
  scenes: [
    scene(c, "living_room", "A tidy living room with one very shiny plant", ["left", "right"], [
      [0, "خبردار! کوئی میرے پودے کے پاس سانس نہ لے۔", { expression: "angry", action: "point", sfx: "record_scratch" }],
      [1, "تم صبح سے اس پودے سے باتیں کر رہے ہو۔", { expression: "confused" }],
      [0, "پورا ایک سال ہو گیا، ایک پتا بھی نہیں گرا۔", { expression: "smug" }],
      [1, "ایک بھی پتا نہیں؟ پورے ایک سال میں؟", { expression: "confused", pauseAfterMs: 500 }],
      [0, "میرے ہاتھ میں جادو ہے۔ پودے میری عزت کرتے ہیں۔", { expression: "happy", action: "wave", sfx: "ding" }],
    ], { transition: "cut" }),
    scene(c, "living_room", "Closer on the plant and its label", ["left", "right"], [
      [1, "تو پھر اس پتے پر میڈ اِن فیکٹری کیوں لکھا ہے؟", { expression: "surprised", action: "point", pauseAfterMs: 600 }],
      [0, "یہ اس کا خاندانی نام ہے۔", { expression: "scared" }],
      [1, "تم ایک سال سے پلاسٹک کو پانی دے رہے ہو!", { expression: "laughing", action: "laugh", sfx: "rimshot" }],
      [0, "تو پھر سارا پانی کون پی رہا تھا؟", { expression: "scared", action: "gasp", sfx: "gasp_sting", pauseAfterMs: 700 }],
      [1, "قالین۔ قالین پر کھمبیاں اُگ آئی ہیں۔", { expression: "surprised" }],
      [0, null, { expression: "crying", action: "facepalm", sfx: "sad_trombone" }],
      [1, "اور جو اصلی پودا میں نے تمہیں دیا تھا، وہ کہاں ہے؟", { expression: "angry" }],
      [0, "وہ بدصورت سا؟ وہ دروازہ روک کر کھڑا ہے۔", { expression: "smug", action: "shrug", sfx: "boing", pauseAfterMs: 500 }],
    ], { camera: { move: "punch_in", focus: c[1]!.slug } }),
  ],
  metadata: { description: "A whole year of hard work, and all it grew was mushrooms. A funny Urdu cartoon.", tags: ["funny urdu cartoon", "plant", "urdu cartoon", "funny cartoon"], hashtags: ["#Shorts", "#UrduCartoon", "#Funny"] },
});
export const MOCK_URDU_TEMPLATES = [urduPlant];

export function mockStory(r: StoryRequest): Story {
  const a = r.cast[r.seed % r.cast.length]!;
  const b = r.cast.find((c) => c.slug !== a.slug) ?? a;
  if (a.slug === b.slug) throw new Error("The mock writer needs at least two characters");
  const used = new Set(r.recent.map((x) => x.title));
  const all = (r.language === "ur" ? MOCK_URDU_TEMPLATES : MOCK_TEMPLATES).map((t) => t([a, b], r));
  const pick = all.find((s) => !used.has(s.title)) ?? all[r.seed % all.length]!;
  const n = r.recent.length;
  return { ...pick, title: used.has(pick.title) ? `${pick.title} (take ${n + 1})` : pick.title, category: r.category, language: r.language, durationSec: r.durationSec, characters: [a.slug, b.slug] };
}

// ---------------------------------------------------------------- tech explainer

type ExplainerScene = Explainer["scenes"][number];
const lines = (...l: (string | [string, number])[]) => l.map((x) => (typeof x === "string" ? { text: x, pauseAfterMs: 250 } : { text: x[0], pauseAfterMs: x[1] }));
const graphic = (layout: ExplainerScene["graphic"]["layout"], heading: string, icons: ExplainerScene["graphic"]["icons"], labels: string[], accent: ExplainerScene["graphic"]["accent"], stat: string | null = null) => ({ layout, heading, icons, labels, stat, accent });

const wifi: Omit<Explainer, "topic"> = {
  title: "How Wi-Fi Reaches Your Phone Without Wires",
  summary: "A router turns data into radio waves that your phone's antenna catches and turns back into data.",
  hook: "Your Wi-Fi is talking to your phone right now.", musicMood: "chill",
  scenes: [
    { graphic: graphic("hero", "Invisible Waves", ["wifi"], [], "blue"), lines: lines("Your Wi-Fi is talking to your phone right now.", "But there are no wires. So how does the message travel?") },
    { graphic: graphic("steps", "Router to Phone", ["router", "signal", "smartphone"], ["Router", "Radio waves", "Phone"], "teal"), lines: lines("The router turns data into radio waves, like a tiny radio station.", "Your phone's antenna catches them and turns them back into data.") },
    { graphic: graphic("stat", "Billions per Second", ["zap"], ["Waves every second"], "orange", "2.4 GHz"), lines: lines("Many routers send waves that wiggle 2.4 billion times a second.", "That is why people call it 2.4 gigahertz Wi-Fi.") },
    { graphic: graphic("compare", "Walls Block Waves", ["wifi", "signal"], ["Open room", "Thick wall"], "purple"), lines: lines("Thick walls and metal soak up the waves, so the signal gets weaker.", "Keep your router high up and near the middle of the house.") },
    { graphic: graphic("list", "Keep It Safe", ["lock", "key"], ["Strong password", "Never share it"], "green"), lines: lines("Always use a strong password so strangers stay out.", ["Wi-Fi is simply a radio that speaks in data.", 700]) },
  ],
  metadata: { description: "No wires, no magic: here is how Wi-Fi really reaches your phone.", tags: ["how wifi works", "wifi explained", "tech explained", "technology"], hashtags: ["#Shorts", "#Tech", "#WiFi"] },
};

const urduWifi: Omit<Explainer, "topic"> = {
  title: "How Wi-Fi Reaches Your Phone Without Wires | Urdu Tech",
  summary: "A router turns data into radio waves that a phone's antenna catches and turns back into data, explained in Urdu.",
  hook: "وائی فائی ابھی آپ کے فون سے بات کر رہا ہے۔", musicMood: "chill",
  scenes: [
    { graphic: graphic("hero", "نظر نہ آنے والی لہریں", ["wifi"], [], "blue"), lines: lines("وائی فائی ابھی آپ کے فون سے بات کر رہا ہے۔", "لیکن کوئی تار نہیں ہے۔ تو پیغام جاتا کیسے ہے؟") },
    { graphic: graphic("steps", "راؤٹر سے فون تک", ["router", "signal", "smartphone"], ["راؤٹر", "ریڈیو لہریں", "فون"], "teal"), lines: lines("راؤٹر ڈیٹا کو ریڈیو لہروں میں بدل دیتا ہے، بالکل ایک چھوٹے ریڈیو اسٹیشن کی طرح۔", "آپ کے فون کا اینٹینا انہیں پکڑتا ہے اور واپس ڈیٹا بنا دیتا ہے۔") },
    { graphic: graphic("stat", "ایک سیکنڈ میں اربوں بار", ["zap"], ["ہر سیکنڈ کی لہریں"], "orange", "2.4 GHz"), lines: lines("بہت سے راؤٹرز کی لہریں ایک سیکنڈ میں دو ارب چالیس کروڑ بار ہلتی ہیں۔", "اسی لیے اسے دو اعشاریہ چار گیگا ہرٹز وائی فائی کہتے ہیں۔") },
    { graphic: graphic("compare", "دیواریں لہریں روکتی ہیں", ["wifi", "signal"], ["کھلا کمرہ", "موٹی دیوار"], "purple"), lines: lines("موٹی دیواریں اور دھات لہروں کو جذب کر لیتی ہیں، اس لیے سگنل کمزور ہو جاتا ہے۔", "راؤٹر کو اونچی جگہ پر اور گھر کے بیچ میں رکھیں۔") },
    { graphic: graphic("list", "محفوظ رکھیں", ["lock", "key"], ["مضبوط پاس ورڈ", "کسی کو نہ بتائیں"], "green"), lines: lines("ہمیشہ مضبوط پاس ورڈ لگائیں تاکہ اجنبی اندر نہ آ سکیں۔", ["وائی فائی بس ایک ریڈیو ہے جو ڈیٹا کی زبان بولتا ہے۔", 700]) },
  ],
  metadata: { description: "No wires, no magic: how Wi-Fi really reaches your phone, explained in Urdu.", tags: ["how wifi works", "urdu tech", "tech explained", "technology"], hashtags: ["#Shorts", "#UrduTech", "#WiFi"] },
};

/** What the mock writer returns for an explainer request: the raw explainer JSON a model would send. */
export function mockExplainer(r: ExplainerRequest): Explainer {
  const pick = r.language === "ur" ? urduWifi : wifi, used = r.recent.some((x) => x.title === pick.title);
  return { ...structuredClone(pick), title: used ? `${pick.title} (take ${r.recent.length + 1})` : pick.title, topic: r.topic };
}
