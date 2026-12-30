import { fullDescription, type VideoMetadata } from "@/core/metadata";

export type YtClient = { accessToken: string; base?: string | null; fetcher?: typeof fetch };
export type VideoResource = { id: string; status?: { privacyStatus?: string; uploadStatus?: string; publishAt?: string; rejectionReason?: string }; snippet?: { title?: string; publishedAt?: string } };
/** 8 MB. Must be a multiple of 256 KB, and small enough to relay well within one serverless call. */
export const CHUNK = 32 * 256 * 1024;

export class YoutubeError extends Error {
  constructor(m: string, public kind: "quota" | "auth" | "retry" | "session_lost" | "fatal", public reason = "") { super(m); this.name = "YoutubeError"; }
}
const root = (c: YtClient) => c.base ?? "https://www.googleapis.com";
const call = (c: YtClient, url: string, init: RequestInit = {}) => (c.fetcher ?? fetch)(url, { ...init, headers: { authorization: `Bearer ${c.accessToken}`, ...init.headers } }).catch((e) => { throw new YoutubeError(`YouTube could not be reached: ${(e as Error).message}`, "retry"); });

async function fail(res: Response): Promise<never> {
  const body = await res.json().catch(() => null), reason: string = body?.error?.errors?.[0]?.reason ?? "", message: string = body?.error?.message ?? `HTTP ${res.status}`;
  if (["quotaExceeded", "dailyLimitExceeded", "uploadLimitExceeded"].includes(reason)) throw new YoutubeError(reason === "uploadLimitExceeded" ? "This channel reached YouTube's daily upload limit. The upload resumes after the limit resets." : "The daily YouTube API quota is used up. The upload resumes after it resets at midnight Pacific time.", "quota", reason);
  if (reason === "youtubeSignupRequired") throw new YoutubeError("This Google account has no YouTube channel. Create one, then reconnect.", "auth", reason);
  if (res.status === 401) throw new YoutubeError("YouTube rejected the connection. Reconnect your channel.", "auth", reason);
  if (res.status >= 500 || res.status === 429 || reason === "rateLimitExceeded") throw new YoutubeError(`YouTube is temporarily unavailable (${res.status})`, "retry", reason);
  throw new YoutubeError(`YouTube refused the request: ${message}`, "fatal", reason);
}

export async function myChannel(c: YtClient): Promise<{ id: string; title: string; thumbnail: string | null }> {
  const res = await call(c, `${root(c)}/youtube/v3/channels?part=snippet&mine=true`); if (!res.ok) await fail(res);
  const ch = (await res.json()).items?.[0]; if (!ch) throw new YoutubeError("This Google account has no YouTube channel. Create one, then reconnect.", "auth");
  return { id: ch.id, title: ch.snippet.title, thumbnail: ch.snippet.thumbnails?.default?.url ?? null };
}

export type UploadSpec = { metadata: VideoMetadata; privacy: "private" | "unlisted" | "public"; publishAt: string | null; madeForKids: boolean; language: string; sizeBytes: number };

/** A future public video is uploaded as private with `publishAt`; YouTube releases it at that exact time.
 * `containsSyntheticMedia` is YouTube's "altered or synthetic content" question. It covers realistic content that could
 * pass for a real person, place or event; YouTube lists fully animated videos as not needing it, so a cartoon answers no.
 */
export function videoBody(s: UploadSpec, now = Date.now()) {
  const scheduled = s.privacy === "public" && s.publishAt && Date.parse(s.publishAt) > now + 5 * 60_000;
  return {
    snippet: { title: s.metadata.title, description: fullDescription(s.metadata), tags: s.metadata.tags, categoryId: "23", defaultLanguage: s.language === "ur" || s.language === "hi" ? s.language : "en", defaultAudioLanguage: s.language === "en" || s.language === "ur" ? s.language : "hi" },
    status: { privacyStatus: scheduled ? "private" : s.privacy, ...(scheduled ? { publishAt: new Date(s.publishAt!).toISOString() } : {}), selfDeclaredMadeForKids: s.madeForKids, containsSyntheticMedia: false, embeddable: true, license: "youtube" },
  };
}

export async function startUpload(c: YtClient, s: UploadSpec): Promise<string> {
  const res = await call(c, `${root(c)}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=${s.privacy === "public"}`, {
    method: "POST", headers: { "content-type": "application/json; charset=UTF-8", "x-upload-content-length": String(s.sizeBytes), "x-upload-content-type": "video/mp4" }, body: JSON.stringify(videoBody(s)),
  });
  if (!res.ok) await fail(res);
  const location = res.headers.get("location"); if (!location) throw new YoutubeError("YouTube did not return an upload address", "retry");
  return location;
}

export type UploadState = { done: false; next: number } | { done: true; video: VideoResource };
async function interpret(res: Response): Promise<UploadState> {
  if (res.status === 308) { const m = /bytes=0-(\d+)/.exec(res.headers.get("range") ?? ""); return { done: false, next: m ? Number(m[1]) + 1 : 0 }; }
  if (res.status === 200 || res.status === 201) return { done: true, video: (await res.json()) as VideoResource };
  if (res.status === 404 || res.status === 410) throw new YoutubeError("The upload session expired", "session_lost");
  return fail(res);
}
/** Asks YouTube how much it holds. Also reports completion when the reply to the final chunk was lost. */
export const uploadStatus = (c: YtClient, session: string, total: number) => call(c, session, { method: "PUT", headers: { "content-range": `bytes */${total}`, "content-length": "0" }, redirect: "manual" }).then(interpret);
export const sendChunk = (c: YtClient, session: string, bytes: ArrayBuffer, start: number, total: number) => call(c, session, { method: "PUT", headers: { "content-range": `bytes ${start}-${start + bytes.byteLength - 1}/${total}`, "content-type": "video/mp4" }, body: bytes, redirect: "manual" }).then(interpret);

export async function getVideos(c: YtClient, ids: string[]): Promise<VideoResource[]> {
  const res = await call(c, `${root(c)}/youtube/v3/videos?part=status,snippet&id=${ids.slice(0, 50).map(encodeURIComponent).join(",")}`); if (!res.ok) await fail(res);
  return (await res.json()).items ?? [];
}
/** Looks for a video this job may already have created, so a lost session can never cause a second copy. */
export async function findRecentUpload(c: YtClient, title: string, since: string): Promise<VideoResource | null> {
  const ch = await call(c, `${root(c)}/youtube/v3/channels?part=contentDetails&mine=true`); if (!ch.ok) await fail(ch);
  const list = (await ch.json()).items?.[0]?.contentDetails?.relatedPlaylists?.uploads; if (!list) return null;
  const res = await call(c, `${root(c)}/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=25&playlistId=${encodeURIComponent(list)}`); if (res.status === 404) return null; if (!res.ok) await fail(res);
  const hit = ((await res.json()).items ?? []).find((i: { snippet: { title: string; publishedAt: string } }) => i.snippet.title === title && Date.parse(i.snippet.publishedAt) >= Date.parse(since) - 60_000);
  return hit ? { id: hit.contentDetails.videoId } : null;
}

/** Quotas reset at midnight Pacific time. */
export function nextQuotaReset(now = new Date()): Date {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", hour: "numeric", minute: "numeric" }).formatToParts(now), v = (t: string) => Number(h.find((p) => p.type === t)!.value);
  return new Date(now.getTime() + (24 * 60 - (v("hour") * 60 + v("minute")) + 5) * 60_000);
}
