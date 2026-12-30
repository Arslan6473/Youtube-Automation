import "server-only";
import { cookies } from "next/headers";
import { pickChannel } from "@/core/channels";
import { PRESET_CHARACTERS, type CastMember } from "@/core/characters";
import { NARRATOR } from "@/core/explainer";
import type { Stage } from "@/core/status";
import type { Story } from "@/core/story";
import { isTechTopic } from "@/core/vocab";
import type { ChannelRow, CharacterRow, EpisodeRow } from "../db/types";
import { HttpError } from "../http";
import { adminDb, BUCKET, must, ok } from "../supabase";

export const toCast = (c: CharacterRow): CastMember => ({ slug: c.slug, name: c.name, personality: c.personality, description: c.description, appearance: c.appearance, voice: c.voice });

export async function log(userId: string, episodeId: string | null, stage: Stage | null, level: "info" | "warn" | "error", message: string) {
  const { error } = await adminDb().from("generation_logs").insert({ user_id: userId, episode_id: episodeId, stage, level, message: message.slice(0, 1000) });
  if (error) console.error("[log]", error.message); // losing a log line must never fail a job
}

/** First visit: gives the account its starter cast. Safe to call on every page load. The sign-up trigger creates the first channel. */
export async function ensureWorkspace(userId: string) {
  const db = adminDb(), p = must(await db.from("profiles").select("seeded_at").eq("id", userId).limit(1))[0];
  if (p?.seeded_at) return;
  if (!p) ok(await db.from("profiles").upsert({ id: userId }));
  ok(await db.from("characters").upsert(PRESET_CHARACTERS.map((c) => ({ ...c, user_id: userId })), { onConflict: "user_id,slug", ignoreDuplicates: true }));
  ok(await db.from("profiles").update({ seeded_at: new Date().toISOString() }).eq("id", userId));
}

export async function listChannels(userId: string): Promise<ChannelRow[]> { return must(await adminDb().from("channels").select("*").eq("user_id", userId).order("created_at").order("id")); }
export async function getChannel(userId: string, channelId: string): Promise<ChannelRow> {
  const row = must(await adminDb().from("channels").select("*").eq("id", channelId).eq("user_id", userId).limit(1))[0];
  if (!row) throw new HttpError(404, "Channel not found");
  return row;
}
/** The channel an episode belongs to. Workers and jobs use this, never the cookie. */
export const channelOf = (ep: Pick<EpisodeRow, "user_id" | "channel_id">) => getChannel(ep.user_id, ep.channel_id);
/** The channel picked in the header, kept in the `channel` cookie. Only for pages and routes: workers have no cookies. */
export async function currentChannel(userId: string): Promise<ChannelRow> {
  const c = pickChannel(await listChannels(userId), (await cookies()).get("channel")?.value);
  if (!c) throw new HttpError(404, "Create a channel first");
  return c;
}

export async function getEpisode(userId: string, id: string): Promise<EpisodeRow> {
  const row = must(await adminDb().from("episodes").select("*").eq("id", id).eq("user_id", userId).limit(1))[0];
  if (!row) throw new HttpError(404, "Episode not found");
  return row;
}
export async function getStory(ep: EpisodeRow): Promise<Story | null> {
  if (!ep.story) return null;
  const scenes = must(await adminDb().from("episode_scenes").select("idx, data").eq("episode_id", ep.id).order("idx"));
  return scenes.length ? { ...ep.story, scenes: scenes.map((s) => s.data) } : null;
}
/**
 * The live cast, so edits to a character apply everywhere. Deleted characters fall back to the episode's snapshot.
 * A tech explainer's narrator is never a saved character, so it always comes from the snapshot, even if a character shares its slug.
 */
export async function getCast(ep: EpisodeRow): Promise<CastMember[]> {
  const tech = isTechTopic(ep.story?.category);
  const live = must(await adminDb().from("characters").select("*").eq("user_id", ep.user_id)).map(toCast).filter((c) => !(tech && c.slug === NARRATOR)), known = new Set(live.map((c) => c.slug));
  return [...live, ...(ep.cast_snapshot ?? []).filter((c) => !known.has(c.slug))].filter((c) => ep.story?.characters.includes(c.slug));
}

export async function signedUrl(path: string, seconds = 3600): Promise<string> { return must(await adminDb().storage.from(BUCKET).createSignedUrl(path, seconds)).signedUrl; }
export async function signedUrls(paths: string[], seconds = 3600): Promise<Record<string, string>> {
  if (!paths.length) return {};
  return Object.fromEntries(must(await adminDb().storage.from(BUCKET).createSignedUrls(paths, seconds)).flatMap((r) => (r.path && r.signedUrl ? [[r.path, r.signedUrl]] : [])));
}
/** Size of a stored file, or 0 when it is missing. Reads the one-byte body: cancelling a fetch response can hang inside Next.js. */
export async function remoteSize(url: string): Promise<number> {
  const res = await fetch(url, { headers: { range: "bytes=0-0" }, cache: "no-store", signal: AbortSignal.timeout(20_000) }); await res.arrayBuffer();
  return res.ok ? Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1] ?? 0) : 0;
}
export async function removeFiles(paths: string[]) { if (paths.length) ok(await adminDb().storage.from(BUCKET).remove(paths)); }

export const WORKER_FRESH_HOURS = 48;
export async function workerHealth(): Promise<{ ready: boolean; detail: string; lastSeen: string | null }> {
  const w = must(await adminDb().from("worker_status").select("*").order("last_seen_at", { ascending: false }).limit(1))[0];
  if (!w) return { ready: false, detail: "No cloud renderer has connected yet", lastSeen: null };
  const fresh = Date.now() - Date.parse(w.last_seen_at) < WORKER_FRESH_HOURS * 3600_000;
  return { ready: w.healthy && fresh, detail: fresh ? w.detail : `The cloud renderer was last seen more than ${WORKER_FRESH_HOURS} hours ago`, lastSeen: w.last_seen_at };
}
