import type { CastMember } from "@/core/characters";
import type { Story } from "@/core/story";
import type { MixLevels } from "@/engine/audio/mix";
import { durationOf, encodeWav, type Pcm } from "@/engine/audio/pcm";
import type { TtsError, TtsProviderId } from "@/engine/audio/tts/types";
import type { Progress } from "@/engine/pipeline";
import { api } from "./api";

export type RenderJob = { jobId: string; token: string; episodeId: string; channelId: string; title: string; seed: number; story: Story; cast: CastMember[]; ttsProvider: TtsProviderId; subtitles: boolean; levels: MixLevels; saved: Record<string, string>; recorded?: string[] };
export type RunProgress = { episodeId: string; title: string; stage: "audio" | "render" | "validation" | "upload"; fraction: number; note: string };

/** PUT with upload progress, straight to storage through a signed URL. */
export function putFile(url: string, body: Blob, onProgress?: (f: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(); x.open("PUT", url); x.setRequestHeader("content-type", body.type);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => (x.status < 300 ? resolve() : reject(new Error(`Storage rejected the file (${x.status}): ${x.responseText.slice(0, 160)}`))); x.onerror = () => reject(new Error("The upload to storage was interrupted")); x.send(body);
  });
}

/**
 * Claims one queued render, produces the video in this browser, stores it and asks the server to verify it.
 * Both the dashboard and the unattended worker page run exactly this function.
 */
/** True when rendering this job would ask Gemini for speech: some line has no saved take yet. */
export const needsGemini = (job: RenderJob) => job.ttsProvider === "gemini" && job.story.scenes.flatMap((s) => s.beats).filter((b) => b.text).length > Object.keys(job.saved).length;

/**
 * `requeue` is asked first: when it returns a message, the job goes straight back to the queue as a quota wait without
 * voicing anything, and the result says `requeued`.
 */
export async function runRenderJob(o: { episodeId?: string; onProgress?: (p: RunProgress) => void; signal?: AbortSignal; requeue?: (job: RenderJob) => string | null }): Promise<{ jobId: string; episodeId: string; publishingJobId: string | null; requeued?: boolean } | null> {
  const { job } = await api<{ job: RenderJob | null }>("/api/render/claim", { episodeId: o.episodeId }); if (!job) return null;
  const send = (body: Record<string, unknown>) => api<never>(`/api/render/${job.jobId}`, { token: job.token, ...body }), stop = new AbortController(); o.signal?.addEventListener("abort", () => stop.abort());
  const skip = o.requeue?.(job);
  if (skip) { await send({ op: "fail", stage: "audio", error: skip, quota: true }); return { jobId: job.jobId, episodeId: job.episodeId, publishingJobId: null, requeued: true }; }
  let last: Progress = { stage: "audio", fraction: 0, note: "Starting" }, misses = 0;
  const show = (p: RunProgress) => o.onProgress?.(p), tell = (p: Progress) => { last = p; show({ episodeId: job.episodeId, title: job.title, ...p }); };
  tell(last);
  // Lines voiced with a quota-limited voice are kept as saved takes, so a retry or re-render never asks for them again.
  const keepTake = async (beatId: string, pcm: Pcm) => { const { path, url } = await send({ op: "take-url", beatId }) as { path: string; url: string }; await putFile(url, new Blob([encodeWav(pcm)], { type: "audio/wav" })); await send({ op: "take", beatId, path, durationSec: durationOf(pcm), spokenAs: pcm.spokenAs ?? null }); };
  // The heartbeat renews the lease. A 409 means another renderer owns the job now, so stop immediately.
  const beat = setInterval(() => { send({ op: "progress", ...last }).then(() => { misses = 0; }, (e) => { if (e.status === 409 || ++misses > 8) stop.abort(); }); }, 6000);
  try {
    const { produceEpisode } = await import("@/engine/pipeline"), r = await produceEpisode({ story: job.story, cast: job.cast, title: job.title, seed: job.seed, provider: job.ttsProvider, channelId: job.channelId, saved: job.saved, recorded: job.recorded ?? [], levels: job.levels, subtitles: job.subtitles, onProgress: tell, signal: stop.signal, onTake: keepTake });
    const urls = await send({ op: "upload-urls" }) as { video: string; thumbnail: string }, up = (f: number) => show({ episodeId: job.episodeId, title: job.title, stage: "upload", fraction: f, note: `Saving ${(r.blob.size / 1048576).toFixed(1)} MB` });
    up(0); await putFile(urls.thumbnail, r.thumbnail); await putFile(urls.video, r.blob, up);
    tell({ stage: "validation", fraction: 0.8, note: "Server is checking the stored file" }); clearInterval(beat);
    return { jobId: job.jobId, episodeId: job.episodeId, publishingJobId: (await send({ op: "complete", ...(r.voiceNote ? { voiceNote: r.voiceNote } : {}) }) as { publishingJobId: string | null }).publishingJobId };
  } catch (e) {
    const message = stop.signal.aborted ? "Rendering was cancelled" : (e as Error).message, quota = (e as TtsError).reason === "quota";
    await send({ op: "fail", stage: last.stage, error: message, permanent: (e as Error).name === "LengthError", quota }).catch(() => {}); // already recorded when the server rejected it
    throw Object.assign(new Error(message), { jobId: job.jobId }, quota ? { name: "QuotaError" } : {});
  } finally { clearInterval(beat); }
}

export type PublishState = { status: "queued" | "uploading" | "published" | "failed"; sent: number; total: number | null; error: string | null; url: string | null; waitUntil: string | null };
/** Drives a YouTube upload one chunk at a time until it finishes, fails, or has to wait for a quota reset. */
export async function runPublish(jobId: string, onProgress?: (p: PublishState) => void): Promise<PublishState> {
  for (;;) {
    const s = await api<PublishState>(`/api/publishing/${jobId}/step`); onProgress?.(s); if (s.status === "published" || s.status === "failed") return s;
    const wait = s.waitUntil ? Date.parse(s.waitUntil) - Date.now() : 0; if (wait > 180_000) return s; if (wait > 0) await new Promise((r) => setTimeout(r, wait + 250));
  }
}
