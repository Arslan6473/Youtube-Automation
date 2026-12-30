import { isTechTopic } from "@/core/vocab";
import "server-only";
import { readOrAdopt } from "@/core/channels";
import { metadataFromStory } from "@/core/metadata";
import type { ChannelRow, PublishingJobRow, YoutubeAccountRow } from "../db/types";
import { env } from "../env";
import { HttpError } from "../http";
import { addSecret, dropSecret, getSecret, putSecret, SecretUnreadable } from "../secrets";
import { adminDb, isDuplicate, must, ok } from "../supabase";
import { CHUNK, findRecentUpload, getVideos, nextQuotaReset, sendChunk, startUpload, uploadStatus, YoutubeError, type VideoResource, type YtClient } from "../youtube/api";
import { GoogleAuthError, refreshAccessToken, type GoogleConfig } from "../youtube/oauth";
import { channelOf, getEpisode, getStory, listChannels, log, remoteSize, removeFiles, signedUrl } from "./common";
import { transition } from "./episodes";

/** The channel's own Google keys when both are saved, else the app's keys from the environment. */
export async function googleConfig(channel: ChannelRow): Promise<GoogleConfig> {
  const secret = channel.google_client_id ? await getSecret(channel.user_id, "google_client_secret", channel.id) : null;
  return { clientId: secret ? channel.google_client_id! : env.googleClientId(), clientSecret: secret ?? env.googleClientSecret(), redirectUri: `${env.appUrl()}/api/youtube/callback`, base: env.googleApi() };
}
/** True while one of the channel's episodes is being uploaded. Its connection and keys must not change until it ends. */
export async function uploadRunning(channelId: string): Promise<boolean> { return !!must(await adminDb().from("episodes").select("id").eq("channel_id", channelId).eq("status", "uploading").limit(1))[0]; }
export async function getAccount(channelId: string): Promise<YoutubeAccountRow | null> { return must(await adminDb().from("youtube_accounts").select("*").eq("channel_id", channelId).limit(1))[0] ?? null; }

/** The user's oldest channel. The upgrade gave it the YouTube connection that existed before channels. */
export async function isOriginalChannel(channel: ChannelRow): Promise<boolean> { return (await listChannels(channel.user_id))[0]?.id === channel.id; }
/** Removes the token saved before channels. Only the original channel may do this, after replacing or disconnecting its connection. */
export async function dropLegacyToken(channel: ChannelRow) { if (await isOriginalChannel(channel)) await dropSecret(channel.user_id, "youtube_refresh_token", ""); }

/** The channel's YouTube refresh token. One saved before channels existed is moved under the original channel on first read; no other channel can take it. */
export async function refreshToken(channel: ChannelRow): Promise<string | null> {
  const kind = "youtube_refresh_token" as const, owns = async () => (await isOriginalChannel(channel)) && (await getAccount(channel.id)) !== null;
  return readOrAdopt({ get: (ref) => getSecret(channel.user_id, kind, ref), put: (ref, v) => addSecret(channel.user_id, kind, v, ref), drop: (ref) => dropSecret(channel.user_id, kind, ref) }, channel.id, await owns());
}

export async function youtubeClient(channel: ChannelRow): Promise<YtClient> {
  const expire = () => adminDb().from("youtube_accounts").update({ status: "reauth_required" }).eq("channel_id", channel.id).then(ok);
  const refresh = await refreshToken(channel).catch(async (e) => { if (!(e instanceof SecretUnreadable)) throw e; await expire(); throw new YoutubeError("The saved YouTube connection can no longer be read. Reconnect your channel.", "auth"); }); if (!refresh) throw new YoutubeError("Connect your YouTube channel first", "auth");
  // Keys that cannot be decrypted will not start working on a retry: the user has to enter them again.
  const config = await googleConfig(channel).catch(async (e) => { if (!(e instanceof SecretUnreadable)) throw e; await expire(); throw new YoutubeError("This channel's Google API keys can no longer be read. Enter the channel's Google keys again on the YouTube Publishing page, then reconnect.", "auth"); });
  try { return { accessToken: await refreshAccessToken(config, refresh), base: env.googleApi() }; }
  catch (e) { if (e instanceof GoogleAuthError && e.reconnect) { await expire(); throw new YoutubeError(e.message, "auth"); } throw new YoutubeError((e as Error).message, "retry"); }
}

/** Approves an episode and creates its single upload job. A second call returns an error instead of a second video. */
export async function enqueuePublish(userId: string, episodeId: string): Promise<PublishingJobRow> {
  const db = adminDb(), ep = await getEpisode(userId, episodeId), account = await getAccount(ep.channel_id);
  if (!account) throw new HttpError(409, "Connect your YouTube channel first, on the YouTube Publishing page");
  if (account.status !== "connected") throw new HttpError(409, "Your YouTube connection expired. Reconnect it on the YouTube Publishing page.");
  if (!ep.video_path) throw new HttpError(409, "Render the video first");
  if (!["awaiting_approval", "failed"].includes(ep.status)) throw new HttpError(409, ep.status === "published" ? "This episode is already on YouTube" : "This episode is not ready to publish");
  const s = await channelOf(ep), privacy = account.public_enabled ? s.privacy : "private", prior = must(await db.from("publishing_jobs").select("*").eq("episode_id", ep.id).eq("status", "failed").order("created_at", { ascending: false }).limit(1))[0];
  let job: PublishingJobRow;
  try {
    // Reusing the failed row keeps its upload session, so a retry resumes instead of starting a second upload.
    job = prior ? must(await db.from("publishing_jobs").update({ status: "queued", error: null, attempts: 0, lease_until: null, privacy, publish_at: ep.publish_at }).eq("id", prior.id).eq("status", "failed").select("*").single())
      : must(await db.from("publishing_jobs").insert({ user_id: userId, episode_id: ep.id, privacy, publish_at: ep.publish_at }).select("*").single());
  } catch (e) { if (isDuplicate(e)) throw new HttpError(409, "This episode is already being uploaded"); throw e; }
  try { await transition(ep, "uploading", { approved_at: new Date().toISOString() }); } catch (e) { if (!prior) await db.from("publishing_jobs").delete().eq("id", job.id).eq("status", "queued"); throw e; }
  await log(userId, ep.id, "upload", "info", `Approved. Queued for YouTube as ${privacy}`);
  return job;
}

async function finish(job: PublishingJobRow, video: VideoResource) {
  const db = adminDb(), now = new Date().toISOString();
  ok(await db.from("publishing_jobs").update({ status: "published", youtube_video_id: video.id, youtube_url: `https://www.youtube.com/shorts/${video.id}`, actual_privacy: video.status?.privacyStatus ?? null, youtube_status: video.status?.uploadStatus ?? null, bytes_sent: job.bytes_total ?? job.bytes_sent, published_at: now, lease_until: null, error: null }).eq("id", job.id));
  ok(await db.from("episodes").update({ status: "published", error: null, failed_stage: null }).eq("id", job.episode_id));
  await dropSecret(job.user_id, "upload_session", job.id);
  await log(job.user_id, job.episode_id, "upload", "info", `Uploaded to YouTube: ${video.id}`);
  // A failed cleanup must not undo a successful upload. The daily job deletes anything left behind.
  await freeStorage(job.user_id, job.episode_id).catch((e) => log(job.user_id, job.episode_id, "upload", "warn", `Could not delete the uploaded file from storage yet: ${(e as Error).message}`));
}

/** YouTube now holds the video, so storage keeps only the small thumbnail. The script stays in the database. */
async function freeStorage(userId: string, episodeId: string) {
  const db = adminDb(), video = must(await db.from("generated_assets").select("path").eq("episode_id", episodeId).eq("kind", "video").is("deleted_at", null)).map((a) => a.path);
  const voices = must(await db.from("audio_assets").select("path").eq("episode_id", episodeId)).map((a) => a.path);
  await removeFiles([...video, ...voices]);
  if (video.length) ok(await db.from("generated_assets").update({ deleted_at: new Date().toISOString() }).in("path", video));
  ok(await db.from("audio_assets").delete().eq("episode_id", episodeId));
  ok(await db.from("episodes").update({ video_path: null }).eq("id", episodeId));
}

const MAX_ATTEMPTS = 6;
/**
 * Sends one chunk and returns. Callers loop until the job is finished, which keeps each serverless call short.
 * The session address and YouTube's own byte count are the source of truth, so any step can be repeated safely.
 */
export async function publishStep(jobId: string, userId?: string): Promise<PublishingJobRow> {
  const db = adminDb(), read = async () => { let q = db.from("publishing_jobs").select("*").eq("id", jobId); if (userId) q = q.eq("user_id", userId); const r = must(await q.limit(1))[0]; if (!r) throw new HttpError(404, "Upload not found"); return r; };
  await read();
  const job = must(await db.rpc("claim_publishing_job", { p_id: jobId }))[0]; if (!job) return read(); // finished, waiting, or another step is running
  const save = (p: Partial<PublishingJobRow>) => db.from("publishing_jobs").update(p).eq("id", job.id).then(ok);
  try {
    const ep = await getEpisode(job.user_id, job.episode_id), channel = await channelOf(ep), yt = await youtubeClient(channel);
    if (!ep.video_path) throw new YoutubeError("The rendered video is no longer in storage. Render it again.", "fatal");
    const url = await signedUrl(ep.video_path, 600).catch(() => { throw new YoutubeError("The rendered video is no longer in storage. Render it again.", "fatal"); }), metadata = ep.metadata ?? metadataFromStory((await getStory(ep))!);
    let session: string | null = null, lost = false, total = job.bytes_total ?? 0, next = 0;
    try { session = await getSecret(job.user_id, "upload_session", job.id); } catch (e) { if (!(e instanceof SecretUnreadable)) throw e; lost = true; }
    if (session || lost) {
      try { if (!session) throw new YoutubeError("The upload session was lost", "session_lost"); const s = await uploadStatus(yt, session, total); if (s.done) { await finish(job, s.video); return read(); } next = s.next; }
      catch (e) {
        if (!(e instanceof YoutubeError && e.kind === "session_lost")) throw e;
        const existing = job.bytes_sent > 0 ? await findRecentUpload(yt, metadata.title, job.created_at) : null;
        if (existing) { await finish(job, (await getVideos(yt, [existing.id]))[0] ?? existing); return read(); }
        session = null;
      }
    }
    if (!session) {
      total = await remoteSize(url); if (!total) throw new YoutubeError("The video could not be read from storage", "retry");
      session = await startUpload(yt, { metadata, privacy: job.privacy, publishAt: job.publish_at, madeForKids: channel.made_for_kids, language: ep.language, sizeBytes: total, tech: isTechTopic(ep.story?.category ?? ep.category) });
      await putSecret(job.user_id, "upload_session", session, job.id); await save({ bytes_total: total, bytes_sent: 0 }); job.bytes_total = total; next = 0;
    }
    const end = Math.min(total, next + CHUNK) - 1, part = await fetch(url, { headers: { range: `bytes=${next}-${end}` }, cache: "no-store" }); if (part.status !== 206) throw new YoutubeError("The video could not be read from storage", "retry");
    await save({ bytes_sent: Math.max(next, 1) }); // marks the session as used before any byte leaves
    const r = await sendChunk(yt, session, await part.arrayBuffer(), next, total);
    if (r.done) await finish({ ...job, bytes_total: total }, r.video); else await save({ bytes_sent: r.next, attempts: 0, lease_until: null, error: null });
  } catch (e) {
    const y = e instanceof YoutubeError ? e : new YoutubeError((e as Error).message, "retry"), attempts = job.attempts + 1;
    if (y.kind === "quota") await save({ error: y.message, lease_until: nextQuotaReset().toISOString() });
    else if (y.kind === "retry" && attempts < MAX_ATTEMPTS) await save({ error: y.message, attempts, lease_until: new Date(Date.now() + Math.min(60_000, 2_000 * 2 ** attempts)).toISOString() });
    else { await save({ status: "failed", error: y.message, attempts, lease_until: null }); ok(await db.from("episodes").update({ status: "failed", failed_stage: "upload", error: y.message }).eq("id", job.episode_id)); }
    await log(job.user_id, job.episode_id, "upload", y.kind === "retry" ? "warn" : "error", y.message);
  }
  return read();
}

/** Continues uploads nobody is watching, for example when a tab was closed halfway. */
export async function resumeOpenUploads(deadline: number): Promise<number> {
  let finished = 0;
  for (const { id } of must(await adminDb().from("publishing_jobs").select("id").in("status", ["queued", "uploading"]).order("created_at").limit(20)))
    while (Date.now() < deadline) { const j = await publishStep(id); if (j.status === "published") { finished++; break; } if (j.status === "failed" || (j.lease_until && Date.parse(j.lease_until) > Date.now())) break; }
  return finished;
}

/** Reads back what YouTube actually did. A video can end up private or removed after a successful upload, and this is how you find out. */
export async function reconcile(channel: ChannelRow) {
  const db = adminDb(), jobs = must(await db.from("publishing_jobs").select("id, youtube_video_id, episodes!inner(channel_id)").eq("user_id", channel.user_id).eq("episodes.channel_id", channel.id).eq("status", "published").gte("published_at", new Date(Date.now() - 14 * 86400_000).toISOString()).order("published_at", { ascending: false }).limit(50)); if (!jobs.length) return;
  const found = new Map((await getVideos(await youtubeClient(channel), jobs.map((j) => j.youtube_video_id!))).map((v) => [v.id, v]));
  for (const j of jobs) { const v = found.get(j.youtube_video_id!); ok(await db.from("publishing_jobs").update({ actual_privacy: v?.status?.privacyStatus ?? "removed", youtube_status: v?.status?.rejectionReason ?? v?.status?.uploadStatus ?? null }).eq("id", j.id)); }
}

/** Frees storage from rejected episodes, and from any published file whose cleanup failed. */
export async function applyRetention(channel: ChannelRow) {
  const db = adminDb(), userId = channel.user_id, cutoff = new Date(Date.now() - channel.retention_days * 86400_000).toISOString();
  // Published: YouTube has the video, so the file goes at once. This also clears files published before this rule existed.
  const published = must(await db.from("episodes").select("id").eq("user_id", userId).eq("channel_id", channel.id).eq("status", "published").not("video_path", "is", null).limit(50));
  for (const e of published) await freeStorage(userId, e.id);
  const old = must(await db.from("episodes").select("id, video_path").eq("user_id", userId).eq("channel_id", channel.id).eq("status", "rejected").not("video_path", "is", null).lt("updated_at", cutoff).limit(50)); if (!old.length) return published.length;
  const files = old.map((e) => e.video_path!); await removeFiles(files); ok(await db.from("generated_assets").update({ deleted_at: new Date().toISOString() }).in("path", files)); ok(await db.from("episodes").update({ video_path: null }).in("id", old.map((e) => e.id))); return published.length + old.length;
}

