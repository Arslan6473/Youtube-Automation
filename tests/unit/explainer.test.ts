import { describe, expect, it } from "vitest";
import { PRESET_CHARACTERS as CAST } from "@/core/characters";
import { buildExplainerPrompt, NARRATOR, narratorCast, parseExplainer, pickTopic, type ExplainerRequest } from "@/core/explainer";
import { metadataFromStory } from "@/core/metadata";
import { mockExplainer, mockStory } from "@/core/mock-stories";
import { buildStoryPrompt } from "@/core/prompt";
import { checkStory, parseStory, StoryError, storySchema } from "@/core/story";
import { buildTimeline } from "@/core/timeline";
import { GRAPHIC_ICONS, TECH_TOPICS } from "@/core/vocab";
import { mockProvider } from "@/server/ai/providers";
import { writeStory } from "@/server/ai/write-story";
import { request as comedyRequest } from "./helpers";

const URDU = /[\u0600-\u06FF]/;
const request = (o: Partial<ExplainerRequest> = {}): ExplainerRequest => ({ topic: "internet", language: "en", durationSec: 45, recent: [], seed: 2, ...o });
const issuesOf = (raw: unknown, r = request()) => { try { parseExplainer(raw, r); return []; } catch (e) { if (!(e instanceof StoryError)) throw e; return e.issues; } };

describe("explainer story", () => {
  for (const language of ["en", "ur"] as const) {
    it(`turns the ${language} mock explainer into a narrator-only story with a graphic on every scene`, () => {
      const r = request({ language }), story = parseExplainer(JSON.stringify(mockExplainer(r)), r);
      expect(story.characters).toEqual([NARRATOR]);
      expect(story.category).toBe("internet");
      expect(story.scenes.every((s) => s.graphic)).toBe(true);
      expect(story.scenes.flatMap((s) => s.beats).every((b) => b.character === NARRATOR && b.text)).toBe(true);
      expect(story.punchline).toBe(story.scenes.at(-1)!.beats.at(-1)!.text);
      expect(checkStory(story, [narratorCast("ur")])).toEqual([]);
      expect(storySchema.safeParse(story).success).toBe(true);
      if (language === "ur") {
        expect(story.scenes.flatMap((s) => s.beats).every((b) => URDU.test(b.text!))).toBe(true);
        for (const v of [story.title, story.metadata.description, ...story.metadata.tags]) expect(v).not.toMatch(URDU);
      }
    });
  }

  it("rejects an icon outside the list, a scene without lines and an Urdu title", () => {
    const bad = mockExplainer(request());
    (bad.scenes[0]!.graphic.icons as string[])[0] = "person";
    expect(issuesOf(bad).map((i) => i.path).join()).toMatch(/icons/);
    const empty = mockExplainer(request()); empty.scenes[1]!.lines = [];
    expect(issuesOf(empty).map((i) => i.path).join()).toMatch(/scenes\.1\.lines/);
    const urdu = mockExplainer(request({ language: "ur" })); urdu.title = "وائی فائی کیسے کام کرتا ہے";
    expect(issuesOf(urdu, request({ language: "ur" })).map((i) => i.path)).toContain("title");
  });

  it("names lines, not beats, when a line breaks a story rule", () => {
    const e = mockExplainer(request()); e.scenes[0]!.lines[0]!.text = "This opening line is far far too long to ever work as a three second hook for anyone";
    expect(issuesOf(e).map((i) => i.path)).toContain("scenes[0].lines[0]");
  });

  it("the narrator is a valid off-screen voice", () => {
    const n = narratorCast("ur");
    expect(n.slug).toBe("narrator"); expect(n.voice.geminiVoice).toBe("Charon"); expect(n.voice.kokoroVoice).toBe("am_puck");
  });

  it("picks a tech topic the channel has not used lately", () => {
    const used = TECH_TOPICS.slice(0, 4);
    for (let n = 0; n < 10; n++) expect(used).not.toContain(pickTopic([...used], n));
    expect(TECH_TOPICS).toContain(pickTopic([...TECH_TOPICS], 3));
  });

  it("tags tech videos as tech, not cartoon comedy", () => {
    const r = request({ language: "ur" }), tags = metadataFromStory(parseExplainer(mockExplainer(r), r)).tags;
    expect(tags).toContain("tech explained"); expect(tags).not.toContain("comedy");
    expect(metadataFromStory(mockStory(comedyRequest())).tags).toContain("comedy");
  });
});

describe("explainer prompt", () => {
  it("states the Urdu, safety and English rules, lists every icon and fits the token budget", () => {
    const p = buildExplainerPrompt(request({ language: "ur", recent: [{ title: "How Bluetooth Pairs", summary: "Pairing explained" }] })), all = p.system + p.user;
    expect(all).toMatch(/Urdu script/); expect(all).toMatch(/No money/); expect(all).toMatch(/investing/); expect(all).toMatch(/crypto/); expect(all).toMatch(/health/);
    expect(all).toMatch(/title, summary, metadata\.description, tags and hashtags are always in plain English/);
    expect(all).toMatch(/Pakistani teen/); expect(all).toContain("How Bluetooth Pairs");
    expect(all).toContain(`about ${Math.round((45 - 4) * 2.3)} spoken words`);
    for (const icon of GRAPHIC_ICONS) expect(p.system).toContain(icon);
    expect((p.system.length + p.user.length) / 3.6).toBeLessThan(3800);
  });
  it("gives Urdu rules only for Urdu", () => expect(buildExplainerPrompt(request({ language: "en" })).user).not.toMatch(/Urdu script/));
});

describe("explainer timeline and writer", () => {
  it("keeps each scene's graphic on the timeline, and comedy scenes have none", () => {
    const r = request(), story = parseExplainer(mockExplainer(r), r), tl = buildTimeline(story);
    tl.scenes.forEach((s, i) => expect(s.graphic).toEqual(story.scenes[i]!.graphic));
    expect(buildTimeline(mockStory(comedyRequest())).scenes.every((s) => s.graphic === undefined && !("graphic" in s))).toBe(true);
  });

  it("writes an explainer with the mock writer, on the requested topic", async () => {
    const { story } = await writeStory({ format: "explainer", providers: [mockProvider], request: request({ topic: "online_safety", language: "ur" }) });
    expect(story.category).toBe("online_safety"); expect(story.characters).toEqual([NARRATOR]);
  });

  it("never offers graphics or tech topics to the comedy writer, and drops a graphic it sends", () => {
    const p = buildStoryPrompt(comedyRequest()).system; expect(p).not.toContain("graphic"); expect(p).not.toContain("how_it_works");
    const s = structuredClone(mockStory(comedyRequest())), r = request(), g = parseExplainer(mockExplainer(r), r).scenes[0]!.graphic;
    expect(parseStory({ ...s, scenes: s.scenes.map((x) => ({ ...x, graphic: g })) }, CAST).scenes.every((x) => !("graphic" in x))).toBe(true);
  });

  it("still writes comedy by default", async () => {
    const { story } = await writeStory({ providers: [mockProvider], request: comedyRequest() });
    expect(story.characters).not.toContain(NARRATOR); expect(story.scenes.every((s) => !s.graphic)).toBe(true);
    expect(CAST.map((c) => c.slug)).toEqual(expect.arrayContaining(story.characters));
  });
});
