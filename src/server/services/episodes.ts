import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { isBuilt, NOT_BUILT_NOTICE } from "@/core/channels";
import type { CastMember } from "@/core/characters";
import { narratorCast, pickTopic } from "@/core/explainer";
import { metadataFromStory, normalizeMetadata, type VideoMetadata } from "@/core/metadata";
import { beatId, checkStory, storySchema, type Story } from "@/core/story";
import { canTransition, type EpisodeStatus } from "@/core/status";
import { takeProvider, voiceProblem } from "@/core/tts-languages";
import { CATEGORIES, isTechTopic, TECH_TOPICS, type Category, type Language, type TechTopic } from "@/core/vocab";
import type { TtsProviderId } from "@/engine/audio/tts/types";
import type { EpisodeRow } from "../db/types";
import { writeStory } from "../ai/write-story";
import { HttpError } from "../http";
import { adminDb, isDuplicate, must, ok } from "../supabase";
import { geminiKey, providersFor } from "./ai";
import { channelOf, getCast, getChannel, getEpisode, getStory, log, removeFiles, toCast } from "./common";

export type NewEpisode = { channelId: string; category: Category | TechTopic | "mix"; language: Language; durationSec: number; characters: string[]; premise?: string | null; slot?: { date: string; publishAt: Date } };

/** Compare-and-set on status: two requests racing on one episode cannot both win. */
export async function transition(ep: EpisodeRow, to: EpisodeStatus, patch: Partial<EpisodeRow> = {}): Promise<EpisodeRow> {
  if (!canTransition(ep.status, to)) throw new HttpError(409, `This episode is ${ep.status.replaceAll("_", " ")} and cannot move to ${to.replaceAll("_", " ")}`);
  const rows = must(await adminDb().from("episodes").update({ error: null, failed_stage: null, ...patch, status: to }).eq("id", ep.id).eq("status", ep.status).select("*"));
  if (!rows[0]) throw new HttpError(409, "This episode was just changed elsewhere. Reload and try again.");
  return rows[0];
}

/** Returns null when a scheduled slot is already taken. */
export async function createEpisode(userId: string, n: NewEpisode): Promise<EpisodeRow | null> {
  // A tech channel rotates tech topics and has no cast; a category from the other format counts as "mix".
  const tech = (await getChannel(userId, n.channelId)).kind === "tech", pool: readonly string[] = tech ? TECH_TOPICS : CATEGORIES;
  let category: string = n.category;
  if (!pool.includes(category)) {
    const used = await recentCategories(userId, n.channelId, tech ? 4 : CATEGORIES.length - 2);
    const fresh = pool.filter((c) => !used.includes(c)), from = fresh.length ? fresh : pool;
    category = from[Math.floor(Math.random() * from.length)]!;
  }
  try {
    return must(await adminDb().from("episodes").insert({ user_id: userId, channel_id: n.channelId, category, language: n.language, duration_sec: n.durationSec, premise: n.premise || null, requested_characters: tech ? [] : n.characters, ...(n.slot ? { origin: "scheduled" as const, slot_date: n.slot.date, publish_at: n.slot.publishAt.toISOString() } : {}) }).select("*").single());
  } catch (e) { if (n.slot && isDuplicate(e)) return null; throw e; }
}

/** Categories (or tech topics) of a channel's latest episodes, newest first. */
async function recentCategories(userId: string, channelId: string, limit: number, except?: string): Promise<string[]> {
  let q = adminDb().from("episodes").select("category").eq("user_id", userId).eq("channel_id", channelId);
  if (except) q = q.neq("id", except);
  return must(await q.order("created_at", { ascending: false }).limit(limit)).map((e) => e.category);
}

export async function queueRender(ep: Pick<EpisodeRow, "id" | "user_id">) {
  try { ok(await adminDb().from("generation_jobs").insert({ user_id: ep.user_id, episode_id: ep.id, kind: "render" })); } catch (e) { if (!isDuplicate(e)) throw e; }
}
async function cancelRender(episodeId: string) { ok(await adminDb().from("generation_jobs").update({ status: "failed", error: "Replaced by a newer request", lease_token: null, lease_until: null }).eq("episode_id", episodeId).eq("kind", "render").in("status", ["queued", "running"])); }

/** Story stage: write, validate, store scenes, then queue the render. Never leaves the episode stuck. */
export async function generateStory(userId: string, episodeId: string, deadline?: number): Promise<EpisodeRow> {
  const db = adminDb(), current = await getEpisode(userId, episodeId);
  // Every caller (generate, retry, the daily run) stops here for a channel whose format is not built, before the episode changes.
  const channel = await channelOf(current);
  if (!isBuilt(channel.kind)) throw new HttpError(409, `${NOT_BUILT_NOTICE}. This channel makes no episodes yet.`);
  const tech = channel.kind === "tech";
  let ep = await transition(current, "generating"), jobId: string | null = null, stage: "story" | "scenes" = "story";
  try {
    // An Urdu episode that could never be voiced fails now, before it spends the writer's quota.
    const voice = await voiceCheck(userId, ep.channel_id, ep.language, channel.tts_provider); if (voice) throw new Error(voice);
    jobId = must(await db.from("generation_jobs").insert({ user_id: userId, episode_id: ep.id, kind: "story", status: "running", stage, runner: "server", attempts: 1, max_attempts: 1, lease_until: new Date(Date.now() + 310_000).toISOString() }).select("id").single()).id;
    const recent = must(await db.from("episodes").select("title, summary").eq("user_id", userId).eq("channel_id", ep.channel_id).neq("id", ep.id).not("title", "is", null).order("created_at", { ascending: false }).limit(120)).map((e) => ({ title: e.title!, summary: e.summary ?? "" }));
    const { providers, skipped } = await providersFor(userId, ep.channel_id);
    for (const s of skipped) await log(userId, ep.id, "story", "warn", s);
    const common = { language: ep.language, durationSec: ep.duration_sec, premise: ep.premise ?? undefined, recent, seed: ep.seed };
    const opts = { providers, deadline, log: (level: "info" | "warn", m: string) => log(userId, ep.id, "story", level, m) };
    let story: Story, provider: string, cast: CastMember[];
    if (tech) {
      // Characters are ignored. An old comedy category (or one a "mix" resolved to) becomes a tech topic the channel has not used lately.
      const topic = isTechTopic(ep.category) ? ep.category : pickTopic(await recentCategories(userId, ep.channel_id, 4, ep.id), ep.seed);
      cast = [narratorCast(ep.language)];
      ({ story, provider } = await writeStory({ ...opts, format: "explainer", request: { ...common, topic } }));
    } else {
      const all = must(await db.from("characters").select("*").eq("user_id", userId).eq("active", true).order("created_at")).map(toCast);
      cast = ep.requested_characters.length ? all.filter((c) => ep.requested_characters.includes(c.slug)) : all;
      if (cast.length < 2) throw new Error("Choose at least two active characters");
      ({ story, provider } = await writeStory({ ...opts, request: { ...common, category: ep.category as Category, cast } }));
    }
    stage = "scenes";
    await saveStory(ep, story, cast);
    // getCast finds the narrator through cast_snapshot, so a tech episode keeps no requested characters.
    ep = await transition(ep, "ready_to_render", { ai_provider: provider, metadata: metadataFromStory(story), ...(tech ? { category: story.category, requested_characters: [] } : {}) });
    ok(await db.from("generation_jobs").update({ status: "succeeded", progress: 1, stage }).eq("id", jobId));
    await queueRender(ep);
    await log(userId, ep.id, "scenes", "info", `Wrote "${story.title}" with ${provider}: ${story.scenes.length} scenes, ${story.scenes.flatMap((s) => s.beats).filter((b) => b.text).length} lines`);
    return ep;
  } catch (e) {
    const message = (e as Error).message;
    if (jobId) await db.from("generation_jobs").update({ status: "failed", error: message }).eq("id", jobId);
    await db.from("episodes").update({ status: "failed", failed_stage: stage, error: message }).eq("id", ep.id).eq("status", "generating");
    await log(userId, ep.id, stage, "error", message);
    throw new HttpError(502, message);
  }
}

/** Why this channel cannot voice an Urdu episode (Kokoro, or Gemini without a key), or null. Other languages are not checked here. */
export async function voiceCheck(userId: string, channelId: string, language: Language, provider: TtsProviderId): Promise<string | null> {
  if (language !== "ur") return null;
  return voiceProblem(language, provider, provider !== "gemini" || !!(await geminiKey(userId, channelId)));
}

async function saveStory(ep: EpisodeRow, story: Story, cast: CastMember[]) {
  const db = adminDb(), { scenes, ...head } = story;
  ok(await db.from("episode_scenes").upsert(scenes.map((s, idx) => ({ user_id: ep.user_id, episode_id: ep.id, idx, background: s.background, description: s.description, data: s })), { onConflict: "episode_id,idx" }));
  ok(await db.from("episode_scenes").delete().eq("episode_id", ep.id).gte("idx", scenes.length));
  ok(await db.from("episodes").update({ title: story.title, summary: story.summary, story: head, cast_snapshot: cast.filter((c) => story.characters.includes(c.slug)) }).eq("id", ep.id));
}

const EDITABLE: EpisodeStatus[] = ["ready_to_render", "awaiting_approval", "failed", "rejected"];
/** Changes spoken lines. The old video no longer matches, so the episode goes back to the render queue. */
export async function editLines(userId: string, id: string, lines: Record<string, string>): Promise<EpisodeRow> {
  const ep = await getEpisode(userId, id), story = await getStory(ep);
  if (!story || !EDITABLE.includes(ep.status)) throw new HttpError(409, "This episode cannot be edited right now");
  story.scenes.forEach((s, si) => s.beats.forEach((b, bi) => { const t = lines[beatId(si, bi)]; if (t !== undefined && b.text) b.text = t.trim() || b.text; }));
  const parsed = storySchema.safeParse(story); if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]!.message);
  const cast = await getCast(ep), problems = checkStory(parsed.data, cast).filter((i) => /Script runs/.test(i.message)); if (problems[0]) throw new HttpError(400, problems[0].message);
  await saveStory(ep, parsed.data, cast);
  return requeue(userId, id);
}
export async function editMetadata(userId: string, id: string, m: VideoMetadata): Promise<void> {
  const ep = await getEpisode(userId, id); if (["uploading", "published"].includes(ep.status)) throw new HttpError(409, "This video is already on its way to YouTube. Edit its details in YouTube Studio.");
  ok(await adminDb().from("episodes").update({ metadata: normalizeMetadata(m) }).eq("id", id));
}

/** Sends an episode back to the start of the render stage with a clean set of attempts. */
export async function requeue(userId: string, id: string): Promise<EpisodeRow> {
  const ep = await getEpisode(userId, id); if (!ep.story) throw new HttpError(409, "This episode has no script yet");
  await cancelRender(id);
  const next = ep.status === "ready_to_render" ? ep : await transition(ep, "ready_to_render"); await queueRender(next); return next;
}

export async function reject(userId: string, id: string) { const ep = await getEpisode(userId, id); await cancelRender(id); await transition(ep, "rejected"); await log(userId, id, null, "info", "Rejected"); }

export async function deleteEpisode(userId: string, id: string) {
  const db = adminDb(), ep = await getEpisode(userId, id); if (["uploading", "generating", "rendering"].includes(ep.status)) throw new HttpError(409, "Wait for the current step to finish before deleting");
  const files = [...must(await db.from("generated_assets").select("path").eq("episode_id", id).is("deleted_at", null)), ...must(await db.from("audio_assets").select("path").eq("episode_id", id))].map((f) => f.path);
  await removeFiles(files); ok(await db.from("episodes").delete().eq("id", id).eq("user_id", userId));
}

/** Identifies the exact input of a synthesised line, so edited lines or voices are never played from an old take. */
export const audioFingerprint = (text: string, member: CastMember, provider: string) => createHash("sha256").update(JSON.stringify([provider, text, member.voice])).digest("hex").slice(0, 32);

/** Saved takes that still match the script. Recordings survive voice changes; generated takes do not. */
export async function savedTakes(ep: EpisodeRow, story: Story, cast: CastMember[]) {
  const provider = (await channelOf(ep)).tts_provider, rows = must(await adminDb().from("audio_assets").select("*").eq("episode_id", ep.id));
  return rows.filter((r) => {
    const m = /^s(\d+)b(\d+)$/.exec(r.beat_id)!, b = story.scenes[+m[1]!]?.beats[+m[2]!], member = cast.find((c) => c.slug === b?.character);
    if (!b?.text || !member) return false;
    return r.fingerprint === (r.source === "recorded" ? recordingFingerprint(b.text) : audioFingerprint(b.text, member, provider));
  });
}
export const recordingFingerprint = (text: string) => createHash("sha256").update(`recorded:${text}`).digest("hex").slice(0, 32);

/** The line a take belongs to, with its speaker. */
export async function takeLine(ep: EpisodeRow, beatId: string) {
  const story = await getStory(ep), [, s, b] = /^s(\d+)b(\d+)$/.exec(beatId) ?? [], beat = story?.scenes[+s!]?.beats[+b!];
  if (!beat?.text) throw new HttpError(404, "That line does not exist");
  const member = (await getCast(ep)).find((c) => c.slug === beat.character); if (!member) throw new HttpError(409, "The character for this line is missing");
  return { text: beat.text, member };
}
/** Where a take is uploaded before `saveTake` attaches it. */
export const takePath = (ep: EpisodeRow, beatId: string) => `${ep.user_id}/${ep.id}/audio/${beatId}-${randomUUID()}.wav`;

/**
 * Attaches an uploaded take to its line, replacing an older one. Used by Audio Studio and by the renderer, which keeps
 * the lines it voiced with a paid-for (quota) voice so a retry never asks again. `spokenAs` records a Hindi reading of an Urdu line.
 */
export async function saveTake(ep: EpisodeRow, t: { beatId: string; path: string; source: "generated" | "recorded"; durationSec: number; spokenAs?: Language | null }) {
  if (!t.path.startsWith(`${ep.user_id}/${ep.id}/audio/${t.beatId}-`) || t.path.includes("..")) throw new HttpError(400, "Unexpected file path");
  const { text, member } = await takeLine(ep, t.beatId), db = adminDb(), provider = (await channelOf(ep)).tts_provider;
  const old = must(await db.from("audio_assets").select("path").eq("episode_id", ep.id).eq("beat_id", t.beatId))[0];
  ok(await db.from("audio_assets").upsert({ user_id: ep.user_id, episode_id: ep.id, beat_id: t.beatId, source: t.source, provider: t.source === "generated" ? takeProvider(provider, t.spokenAs && t.spokenAs !== ep.language ? t.spokenAs : null) : null, duration_sec: t.durationSec, path: t.path, fingerprint: t.source === "recorded" ? recordingFingerprint(text) : audioFingerprint(text, member, provider) }, { onConflict: "episode_id,beat_id" }));
  if (old && old.path !== t.path) await removeFiles([old.path]).catch(() => {});
}
