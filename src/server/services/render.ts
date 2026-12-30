import "server-only";
import { isBuilt } from "@/core/channels";
import { UrlSource } from "mediabunny";
import type { Stage } from "@/core/status";
import type { Language } from "@/core/vocab";
import { validateVideo } from "@/core/validate-video";
import type { GenerationJobRow } from "../db/types";
import { HttpError, type Actor } from "../http";
import { dropSecret } from "../secrets";
import { adminDb, BUCKET, must, ok } from "../supabase";
import { channelOf, getCast, getEpisode, getStory, log, remoteSize, removeFiles, signedUrl, signedUrls, workerHealth } from "./common";
import { savedTakes, saveTake, takeLine, takePath, voiceCheck } from "./episodes";
import { enqueuePublish } from "./publishing";

/** Leases one render job and returns everything the browser pipeline needs. */
export async function claimRender(actor: Actor, episodeId?: string) {
  const db = adminDb();
  ok(await db.rpc("sweep_stale_jobs", {}));
  const job = must(await db.rpc("claim_render_job", { p_runner: actor.kind === "worker" ? "worker" : "browser", p_user: actor.kind === "user" ? actor.userId : null, p_episode: episodeId ?? null }))[0];
  if (!job) return null;
  let stage: Stage = "render", permanent = false;
  try {
    const ep = await getEpisode(job.user_id, job.episode_id), story = await getStory(ep), cast = await getCast(ep), s = await channelOf(ep);
    if (!story) throw new Error("The script is missing");
    const missing = story.characters.filter((c) => !cast.some((m) => m.slug === c)); if (missing.length) throw new Error(`Missing characters: ${missing.join(", ")}`);
    const takes = await savedTakes(ep, story, cast), urls = await signedUrls(takes.map((t) => t.path));
    // An Urdu episode without a voice that speaks Urdu fails for good with the fix in its message; retrying cannot help.
    const unvoiced = story.scenes.flatMap((sc) => sc.beats).filter((b) => b.text).length > takes.length, voice = unvoiced ? await voiceCheck(ep.user_id, ep.channel_id, story.language, s.tts_provider) : null;
    if (voice) { stage = "audio"; permanent = true; throw new Error(voice); }
    await log(ep.user_id, ep.id, "audio", "info", `Render started ${actor.kind === "worker" ? "on the cloud renderer" : "in the browser"} (attempt ${job.attempts} of ${job.max_attempts})`);
    return {
      jobId: job.id, token: job.lease_token!, episodeId: ep.id, channelId: ep.channel_id, title: ep.metadata?.title ?? story.title, seed: ep.seed, story, cast, ttsProvider: s.tts_provider, subtitles: s.subtitles,
      levels: { voice: s.voice_volume, music: s.music_volume, sfx: s.sfx_volume }, saved: Object.fromEntries(takes.flatMap((t) => (urls[t.path] ? [[t.beat_id, urls[t.path]!]] : []))), recorded: takes.filter((t) => t.source === "recorded").map((t) => t.beat_id),
    };
  } catch (e) { await failJob(job, stage, (e as Error).message, permanent); throw new HttpError(409, (e as Error).message); }
}

/** Loads a job only for the renderer that currently holds its lease. */
async function held(actor: Actor, jobId: string, token: string): Promise<GenerationJobRow> {
  let q = adminDb().from("generation_jobs").select("*").eq("id", jobId).eq("lease_token", token).eq("status", "running"); if (actor.kind === "user") q = q.eq("user_id", actor.userId);
  const job = must(await q.limit(1))[0]; if (!job) throw new HttpError(409, "This render was taken over or cancelled"); return job;
}

export async function renderProgress(actor: Actor, jobId: string, token: string, p: { stage: "audio" | "render" | "validation"; fraction: number; note: string }) {
  const job = await held(actor, jobId, token);
  ok(await adminDb().from("generation_jobs").update({ stage: p.stage, progress: p.fraction, note: p.note.slice(0, 200), lease_until: new Date(Date.now() + 180_000).toISOString() }).eq("id", job.id).eq("lease_token", token));
}

const paths = (job: GenerationJobRow) => { const base = `${job.user_id}/${job.episode_id}/${job.lease_token}`; return { video: `${base}.mp4`, thumbnail: `${base}.jpg` }; };

export async function renderUploadUrls(actor: Actor, jobId: string, token: string) {
  const job = await held(actor, jobId, token), p = paths(job), st = adminDb().storage.from(BUCKET);
  const [video, thumbnail] = [must(await st.createSignedUploadUrl(p.video, { upsert: true })), must(await st.createSignedUploadUrl(p.thumbnail, { upsert: true }))];
  return { video: video.signedUrl, thumbnail: thumbnail.signedUrl };
}

/** Trusts nothing from the browser: the stored file is demuxed again here before the episode may advance. */
export async function completeRender(actor: Actor, jobId: string, token: string, voiceNote?: string): Promise<{ status: string; publishingJobId: string | null }> {
  const db = adminDb(), job = await held(actor, jobId, token), p = paths(job);
  ok(await db.from("generation_jobs").update({ stage: "validation", progress: 0.5, note: "Checking the stored file", lease_until: new Date(Date.now() + 180_000).toISOString() }).eq("id", job.id));
  const url = await signedUrl(p.video, 600), size = await remoteSize(url);
  if (!size) { await failJob(job, "validation", "The video did not reach storage"); throw new HttpError(409, "The video did not reach storage"); }
  const report = await Promise.race([validateVideo(new UrlSource(url, { requestInit: { cache: "no-store" } }), size), new Promise<never>((_, no) => setTimeout(() => no(new Error("Checking the stored video timed out")), 80_000))]).catch(async (e) => { await failJob(job, "validation", (e as Error).message); throw new HttpError(502, (e as Error).message); });
  if (!report.ok) { const m = `The stored video failed validation: ${report.problems.join("; ")}`; await removeFiles([p.video, p.thumbnail]); await failJob(job, "validation", m); throw new HttpError(422, m); }

  const done = must(await db.from("generation_jobs").update({ status: "succeeded", progress: 1, note: null, lease_token: null, lease_until: null }).eq("id", job.id).eq("lease_token", token).select("id")); if (!done[0]) throw new HttpError(409, "This render was taken over or cancelled");
  const old = must(await db.from("generated_assets").select("path").eq("episode_id", job.episode_id).is("deleted_at", null)).map((a) => a.path);
  ok(await db.from("generated_assets").insert([{ user_id: job.user_id, episode_id: job.episode_id, kind: "video", path: p.video, mime: "video/mp4", size_bytes: size }, { user_id: job.user_id, episode_id: job.episode_id, kind: "thumbnail", path: p.thumbnail, mime: "image/jpeg", size_bytes: 0 }]));
  ok(await db.from("episodes").update({ status: "awaiting_approval", video_path: p.video, thumbnail_path: p.thumbnail, video_report: report, rendered_at: new Date().toISOString(), error: null, failed_stage: null }).eq("id", job.episode_id).eq("status", "rendering"));
  // An upload that failed earlier was for the previous file. Its session must not be resumed with new bytes.
  for (const j of must(await db.from("publishing_jobs").select("id").eq("episode_id", job.episode_id).eq("status", "failed"))) { await dropSecret(job.user_id, "upload_session", j.id); ok(await db.from("publishing_jobs").update({ bytes_total: null, bytes_sent: 0 }).eq("id", j.id)); }
  if (old.length) { await removeFiles(old).catch(() => {}); ok(await db.from("generated_assets").update({ deleted_at: new Date().toISOString() }).in("path", old)); }
  if (voiceNote) await log(job.user_id, job.episode_id, "audio", "info", voiceNote);
  await log(job.user_id, job.episode_id, "validation", "info", `Verified MP4: H.264 ${report.width}x${report.height}, AAC, ${report.durationSec.toFixed(1)}s, ${(size / 1048576).toFixed(1)} MB`);

  const ep = await getEpisode(job.user_id, job.episode_id), s = await channelOf(ep);
  if (s.enabled && s.mode === "automatic" && isBuilt(s.kind) && (await workerHealth()).ready) {
    if (ep.origin === "scheduled") try { return { status: "uploading", publishingJobId: (await enqueuePublish(job.user_id, job.episode_id)).id }; } catch (e) { await log(job.user_id, job.episode_id, "upload", "error", `Could not publish automatically: ${(e as Error).message}`); }
  }
  return { status: "awaiting_approval", publishingJobId: null };
}

/** Every quota wait is logged with this start, so the time an episode has been waiting can be read back from its log. */
const QUOTA_WAIT = "Waiting for the voice quota: ";
export const QUOTA_GAVE_UP = "Gemini's free voice limit kept running out; add a key with more quota or switch the voice";
const QUOTA_DAYS = 3;

/** When this episode's current run of quota waits began: the oldest of its latest log lines that are only quota waits and render starts. */
async function waitingSince(episodeId: string): Promise<number | null> {
  const rows = must(await adminDb().from("generation_logs").select("message, created_at").eq("episode_id", episodeId).order("created_at", { ascending: false }).limit(60));
  let since: number | null = null;
  for (const r of rows) { if (r.message.startsWith(QUOTA_WAIT)) since = Date.parse(r.created_at); else if (!r.message.startsWith("Render started")) break; }
  return since;
}

/**
 * Ends a render attempt. `quota` (the voice service's free limit is used up) gives the attempt back and puts the job at
 * the back of the queue, so other channels' renders go first; the lines voiced so far are saved takes, so the next try
 * only voices the rest. After waiting more than three days it fails for good.
 */
async function failJob(job: GenerationJobRow, stage: Stage, message: string, permanent = false, quota = false) {
  const db = adminDb();
  if (quota) { const since = await waitingSince(job.episode_id); if (since !== null && Date.now() - since > QUOTA_DAYS * 86_400_000) { quota = false; permanent = true; message = QUOTA_GAVE_UP; } }
  const again = quota || (!permanent && job.attempts < job.max_attempts);
  const rows = must(await db.from("generation_jobs").update({ status: again ? "queued" : "failed", error: message, lease_token: null, lease_until: null, note: null, ...(quota ? { attempts: Math.max(0, job.attempts - 1), created_at: new Date().toISOString() } : {}) }).eq("id", job.id).eq("lease_token", job.lease_token!).select("id")); if (!rows[0]) return;
  ok(await db.from("episodes").update({ status: again ? "ready_to_render" : "failed", failed_stage: stage, error: message }).eq("id", job.episode_id).eq("status", "rendering"));
  await log(job.user_id, job.episode_id, stage, quota ? "warn" : "error", quota ? `${QUOTA_WAIT}${message}` : `${message}${again ? " (will retry)" : ""}`);
}
export async function failRender(actor: Actor, jobId: string, token: string, stage: "audio" | "render" | "validation", message: string, permanent = false, quota = false) { await failJob(await held(actor, jobId, token), stage, message.slice(0, 600), permanent && !quota, quota); }

/** Where the renderer uploads a line it voiced, before `renderTake` keeps it. */
export async function renderTakeUrl(actor: Actor, jobId: string, token: string, beatId: string) {
  const job = await held(actor, jobId, token), ep = await getEpisode(job.user_id, job.episode_id); await takeLine(ep, beatId);
  const path = takePath(ep, beatId); return { path, url: must(await adminDb().storage.from(BUCKET).createSignedUploadUrl(path)).signedUrl };
}
export async function renderTake(actor: Actor, jobId: string, token: string, t: { beatId: string; path: string; durationSec: number; spokenAs?: Language | null }) {
  const job = await held(actor, jobId, token); await saveTake(await getEpisode(job.user_id, job.episode_id), { ...t, source: "generated" });
}
