import type { Story } from "./story";
import { isTechTopic } from "./vocab";

export type VideoMetadata = { title: string; description: string; tags: string[]; hashtags: string[] };

const BAD = /[<>]/g; // YouTube rejects angle brackets in titles and descriptions.
const clip = (s: string, n: number) => {
  const chars = [...s];
  if (chars.length <= n) return s;
  const cut = chars.slice(0, n - 1).join("");
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), n / 2)).trimEnd()}…`;
};
// Marks (\p{M}) and the zero-width non-joiner keep Urdu and Hindi spellings intact.
const hashtag = (h: string) => "#" + h.replace(/^#+/, "").replace(/[^\p{L}\p{N}\p{M}\u200C_]/gu, "");

/** Enforces YouTube's documented limits: title 100 chars, description 5000 bytes, tags 500 chars in total. */
export function normalizeMetadata(m: VideoMetadata): VideoMetadata {
  const hashtags = [...new Set(m.hashtags.map(hashtag).filter((h) => h.length > 1))].slice(0, 6);
  const tags: string[] = [];
  let used = 0;
  for (const raw of m.tags) {
    const t = raw.replace(BAD, "").replace(/[,"#]/g, "").trim();
    // Tags containing spaces are counted with surrounding quotes.
    const cost = t.length + (t.includes(" ") ? 2 : 0) + (tags.length ? 1 : 0);
    if (!t || tags.some((x) => x.toLowerCase() === t.toLowerCase()) || used + cost > 480) continue;
    tags.push(t);
    used += cost;
  }
  return {
    title: clip(m.title.replace(BAD, "").replace(/\s+/g, " ").trim(), 100) || "Untitled cartoon",
    description: clip(m.description.replace(BAD, "").trim(), 1200),
    tags,
    hashtags,
  };
}

export function metadataFromStory(story: Story): VideoMetadata {
  const hashtags = [...story.metadata.hashtags];
  if (!hashtags.some((h) => /shorts/i.test(h))) hashtags.unshift("#Shorts");
  const urdu = story.language === "ur", extra = isTechTopic(story.category) ? [...(urdu ? ["urdu tech"] : []), "tech explained", "technology"] : [...(urdu ? ["urdu cartoon", "urdu comedy"] : []), "cartoon", "animation", "comedy"];
  return normalizeMetadata({ title: story.title, description: story.metadata.description, tags: [...story.metadata.tags, ...extra], hashtags });
}

export function fullDescription(m: VideoMetadata): string {
  return [m.description, m.hashtags.join(" ")].filter(Boolean).join("\n\n");
}
