import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/auto-refresh";
import { EpisodeActions } from "@/components/episode-actions";
import { MetadataForm, ScriptEditor } from "@/components/episode-editors";
import { Card, CardTitle, LinkButton, Notice, PageTitle, StatusPill } from "@/components/ui";
import { cx } from "@/lib/cx";
import { STAGE_LABELS, STAGES, type EpisodeStatus, type Stage } from "@/core/status";
import { CATEGORY_LABELS, LANGUAGE_LABELS, type Category } from "@/core/vocab";
import { uuid } from "@/server/http";
import { requirePage } from "@/server/page";
import { getCast, getStory, signedUrl } from "@/server/services/common";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Episode" };

/** How far through the six production stages an episode is. */
function progress(status: EpisodeStatus, failed: Stage | null, running: string | null): { done: number; at: Stage | null } {
  const i = (s: Stage) => STAGES.indexOf(s);
  switch (status) { case "pending": return { done: 0, at: null }; case "generating": return { done: 0, at: "story" }; case "ready_to_render": return { done: 2, at: null }; case "rendering": { const s = (STAGES.find((x) => x === running) ?? "audio") as Stage; return { done: i(s), at: s }; } case "awaiting_approval": case "rejected": return { done: 5, at: null }; case "uploading": return { done: 5, at: "upload" }; case "published": return { done: 6, at: null }; case "failed": return { done: failed ? i(failed) : 0, at: null }; }
}
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; if (!uuid.safeParse(id).success) notFound(); const { db } = await requirePage(), ep = must(await db.from("episodes").select("*").eq("id", id).limit(1))[0]; if (!ep) notFound();
  const [story, cast, video, poster, logs, pub, job, yt] = await Promise.all([getStory(ep), getCast(ep), ep.video_path ? signedUrl(ep.video_path).catch(() => null) : null, ep.thumbnail_path ? signedUrl(ep.thumbnail_path).catch(() => null) : null, db.from("generation_logs").select("*").eq("episode_id", id).order("created_at", { ascending: false }).limit(40).then(must), db.from("publishing_jobs").select("*").eq("episode_id", id).order("created_at", { ascending: false }).limit(1).then(must), db.from("generation_jobs").select("stage, progress, note, status, runner").eq("episode_id", id).eq("kind", "render").order("created_at", { ascending: false }).limit(1).then(must), db.from("youtube_accounts").select("status").eq("channel_id", ep.channel_id).limit(1).then(must)]);
  const upload = pub[0], render = job[0], p = progress(ep.status, ep.failed_stage, render?.status === "running" ? render.stage : null), title = ep.title ?? "Untitled episode", editable = ["ready_to_render", "awaiting_approval", "failed", "rejected"].includes(ep.status), r = ep.video_report;
  return <><AutoRefresh active={["generating", "rendering", "uploading", "pending"].includes(ep.status)} seconds={5} />
    <PageTitle title={title} actions={story && <LinkButton href={`/studio?episode=${id}`}>Open in Animation Studio</LinkButton>}>{ep.summary}</PageTitle>
    <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-dim"><StatusPill status={ep.status} /><span>{CATEGORY_LABELS[ep.category as Category] ?? ep.category}</span><span>{LANGUAGE_LABELS[ep.language]}</span>{ep.ai_provider && <span>Written by {ep.ai_provider}</span>}</div>
    <ol className="mb-6 grid grid-cols-3 gap-2 sm:grid-cols-6">{STAGES.map((s, i) => { const bad = ep.status === "failed" && ep.failed_stage === s, now = p.at === s; return <li key={s}><div className={cx("h-1.5 rounded-full", bad ? "bg-coral" : now ? "belt" : i < p.done ? "bg-mint" : "bg-line")} /><p className={cx("mt-1.5 text-xs font-medium", bad ? "text-coral" : now || i < p.done ? "text-fg" : "text-dim")}>{STAGE_LABELS[s]}<span className="sr-only">: {bad ? "failed" : now ? "in progress" : i < p.done ? "done" : "waiting"}</span></p></li>; })}</ol>
    {render?.status === "running" && <Notice className="mb-4">{render.runner === "worker" ? "Cloud renderer" : "Browser"}: {render.note ?? "starting"} ({Math.round(render.progress * 100)}% of this stage)</Notice>}
    {ep.error && <Notice tone={ep.status === "failed" ? "error" : "info"} className="mb-4">{ep.status === "failed" ? "" : "Last attempt: "}{ep.error}</Notice>}
    {upload?.error && ep.status === "uploading" && <Notice className="mb-4">{upload.error}</Notice>}
    {upload?.status === "published" && upload.actual_privacy === "private" && upload.privacy === "public" && (!upload.publish_at || new Date(upload.publish_at) < new Date()) && <Notice tone="error" className="mb-4">You asked for a public video but YouTube is keeping it private. Open it in YouTube Studio to see why, and read “Publishing publicly” in the README.</Notice>}
    <div className="mb-8"><EpisodeActions id={id} title={title} status={ep.status} failedStage={ep.failed_stage} canPublish={yt[0]?.status === "connected"} hasVideo={Boolean(ep.video_path)} openUpload={upload && ["queued", "uploading"].includes(upload.status) ? upload.id : null} /></div>
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]"><div className="space-y-6">
      {video ? <div><video key={ep.video_path} src={video} poster={poster ?? undefined} controls playsInline preload="metadata" className="aspect-[9/16] w-full rounded-2xl border border-line bg-black" /><a href={`${video}&download=${encodeURIComponent(`${title.replace(/[^\p{L}\p{M}\p{N}\u200C _-]/gu, "").trim() || "episode"}.mp4`)}`} className="mt-2 inline-block text-sm font-semibold text-sun hover:underline">Download MP4</a></div> : <div className="grid aspect-[9/16] place-items-center rounded-2xl border border-dashed border-line p-8 text-center text-sm text-dim">{ep.status === "published" ? "Removed from storage after publishing. The video is on YouTube." : "The video appears here after rendering."}</div>}
      {r && <Card><CardTitle>Verified file</CardTitle><dl className="grid grid-cols-2 gap-y-2 text-sm">{[["Container", r.container], ["Video", `H.264, ${r.fps} fps`], ["Audio", `AAC, ${r.sampleRate / 1000} kHz`], ["Size", `${r.width}x${r.height}`], ["Length", `${r.durationSec.toFixed(1)} s`], ["File", `${(r.sizeBytes / 1048576).toFixed(1)} MB`]].map(([k, v]) => <div key={k} className="contents"><dt className="text-dim">{k}</dt><dd>{v}</dd></div>)}</dl></Card>}
      {upload?.youtube_url && <Card><CardTitle>On YouTube</CardTitle><a href={upload.youtube_url} target="_blank" rel="noreferrer" className="break-all text-sm font-semibold text-sun hover:underline">{upload.youtube_url}</a><p className="mt-2 text-sm text-dim">Video ID {upload.youtube_video_id}{upload.actual_privacy && `, currently ${upload.actual_privacy}`}{upload.publish_at && upload.privacy === "public" && new Date(upload.publish_at) > new Date() && `, goes public ${new Date(upload.publish_at).toUTCString()}`}</p></Card>}
    </div><div className="min-w-0 space-y-6">
      {ep.metadata && <MetadataForm key={JSON.stringify(ep.metadata)} id={id} value={ep.metadata} locked={["uploading", "published"].includes(ep.status)} />}
      {story && <ScriptEditor key={ep.updated_at} id={id} story={story} names={Object.fromEntries(cast.map((c) => [c.slug, c.name]))} editable={editable} hasVideo={Boolean(ep.video_path)} />}
      <Card><CardTitle>Activity</CardTitle>{logs.length === 0 ? <p className="text-sm text-dim">Nothing yet.</p> : <ul className="space-y-2.5 text-sm">{logs.map((l) => <li key={l.id} className="flex gap-3"><time dateTime={l.created_at} className="w-28 shrink-0 text-xs leading-5 text-dim">{new Date(l.created_at).toLocaleString("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC</time><span className={cx("min-w-0 break-words", l.level === "error" ? "text-coral" : l.level === "warn" && "text-sun")}>{l.message}</span></li>)}</ul>}</Card>
    </div></div></>;
}
