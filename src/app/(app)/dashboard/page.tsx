import type { Metadata } from "next";
import Link from "next/link";
import { STATUS_LABELS, type EpisodeStatus } from "@/core/status";
import { AutoRefresh } from "@/components/auto-refresh";
import { EpisodeActions } from "@/components/episode-actions";
import { EpisodeThumb } from "@/components/episode-thumb";
import { Card, CardTitle, Empty, LinkButton, PageTitle, StatusPill } from "@/components/ui";
import { cx } from "@/lib/cx";
import { nextSlot } from "@/core/schedule";
import { requirePage } from "@/server/page";
import { currentChannel, signedUrls, workerHealth } from "@/server/services/common";
import { must } from "@/server/supabase";

export const metadata: Metadata = { title: "Dashboard" };
const LINE: [string, EpisodeStatus[]][] = [["Writing", ["pending", "generating"]], ["To render", ["ready_to_render"]], ["Rendering", ["rendering"]], ["Your approval", ["awaiting_approval"]], ["Uploading", ["uploading"]], ["On YouTube", ["published"]]];

export default async function Dashboard() {
  const { db, user } = await requirePage(), settings = await currentChannel(user.id);
  const [statuses, latest, yt, jobs, worker] = await Promise.all([
    db.from("episodes").select("status").eq("channel_id", settings.id).then(must), db.from("episodes").select("id, title, status, failed_stage, error, category, thumbnail_path, video_path, created_at, publish_at, slot_date").eq("channel_id", settings.id).order("created_at", { ascending: false }).limit(6).then(must),
    db.from("youtube_accounts").select("channel_title, status").eq("channel_id", settings.id).limit(1).then(must), db.from("publishing_jobs").select("id, episode_id, status").in("status", ["queued", "uploading"]).then(must), workerHealth(),
  ]);
  const count = (s: EpisodeStatus[]) => statuses.filter((e) => s.includes(e.status)).length, thumbs = await signedUrls(latest.flatMap((e) => e.thumbnail_path ?? [])), account = yt[0], connected = account?.status === "connected";
  const when = (d: string | Date) => new Intl.DateTimeFormat("en", { timeZone: settings.timezone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(d));
  const upcoming = latest.filter((e) => e.publish_at && Date.parse(e.publish_at) > new Date().getTime() && e.status !== "rejected"), next = settings.enabled ? nextSlot(new Date(), settings.publish_time, settings.timezone) : null;
  const stats: [string, number, string][] = [["Episodes made", statuses.length, "text-fg"], ["Published", count(["published"]), "text-mint"], ["Waiting for you", count(["awaiting_approval"]), "text-sun"], ["Failed", count(["failed"]), count(["failed"]) ? "text-coral" : "text-fg"]];
  return <><AutoRefresh active={count(["generating", "rendering", "uploading"]) > 0} />
    <PageTitle title="Dashboard" actions={<LinkButton href="/generate" variant="primary">Generate episode</LinkButton>} />
    <dl className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">{stats.map(([l, n, c]) => <div key={l} className="bg-panel p-5"><dt className="text-sm text-dim">{l}</dt><dd className={cx("mt-1 font-display text-4xl font-bold tabular-nums", c)}>{n}</dd></div>)}</dl>
    <Card className="mb-6"><CardTitle note="Where every episode is right now">Production line</CardTitle><ol className="grid grid-cols-3 gap-2 sm:grid-cols-6">{LINE.map(([l, s]) => { const n = count(s); return <li key={l} className="text-center"><div className={cx("h-2 rounded-full", n ? ["generating", "rendering", "uploading"].some((x) => s.includes(x as EpisodeStatus)) ? "belt" : "bg-sun" : "bg-line")} /><p className={cx("mt-2 font-display text-2xl font-bold tabular-nums", !n && "text-dim/60")}>{n}</p><p className="text-xs text-dim">{l}</p></li>; })}</ol></Card>
    <div className="grid gap-6 lg:grid-cols-[1.7fr_1fr]">
      <section><h2 className="mb-3 text-lg font-bold">Latest episodes</h2>
        {latest.length === 0 ? <Empty title="No episodes yet" action={<LinkButton href="/generate" variant="primary">Generate your first episode</LinkButton>}>{settings.kind === "tech" ? "Pick a topic and the factory writes a narrated explainer." : "Pick a comedy category and the factory writes a script for your cast."}</Empty> :
          <ul className="space-y-3">{latest.map((e) => <li key={e.id} className="flex gap-4 rounded-2xl border border-line bg-panel p-3"><EpisodeThumb url={e.thumbnail_path ? thumbs[e.thumbnail_path] : undefined} className="w-20" /><div className="min-w-0 flex-1 py-1"><div className="flex flex-wrap items-start justify-between gap-2"><Link href={`/episodes/${e.id}`} className="font-semibold hover:underline">{e.title ?? "Untitled episode"}</Link><StatusPill status={e.status} /></div>{e.error && <p className="mt-1 line-clamp-2 text-xs text-coral">{e.error}</p>}<div className="mt-3"><EpisodeActions compact id={e.id} title={e.title ?? "Episode"} status={e.status} failedStage={e.failed_stage} canPublish={connected} hasVideo={Boolean(e.video_path)} openUpload={jobs.find((j) => j.episode_id === e.id)?.id ?? null} /></div></div></li>)}</ul>}</section>
      <aside className="space-y-6"><Card><CardTitle>Schedule</CardTitle>{next ? <><p className="text-sm">{upcoming.some((e) => e.slot_date === next.date) ? "In production for" : "Next slot"} <strong>{when(next.publishAt)}</strong></p><p className="mt-1 text-sm text-dim">{settings.mode === "automatic" ? "Publishes without approval" : "Waits for your approval"}</p>{upcoming.length > 0 && <ul className="mt-4 space-y-2 border-t border-line pt-4 text-sm">{upcoming.map((e) => <li key={e.id} className="flex justify-between gap-3"><Link className="truncate hover:underline" href={`/episodes/${e.id}`}>{e.title ?? STATUS_LABELS[e.status]}</Link><span className="shrink-0 text-dim">{when(e.publish_at!)}</span></li>)}</ul>}</> : <p className="text-sm text-dim">Daily automation is off.</p>}{settings.last_run_result && <p className="mt-4 border-t border-line pt-3 text-xs text-dim">Last run: {settings.last_run_result}</p>}<LinkButton href="/automation" className="mt-4 w-full">{settings.enabled ? "Change schedule" : "Set up automation"}</LinkButton></Card>
        <Card><CardTitle>Connections</CardTitle><ul className="space-y-3 text-sm"><Status ok={connected} name="YouTube" text={account ? (connected ? account.channel_title : "Reconnect needed") : "Not connected"} href="/youtube" /><Status ok={worker.ready} name="Cloud renderer" text={worker.ready ? "Ready" : "Not running"} href="/automation" /></ul></Card></aside>
    </div></>;
}
const Status = ({ ok, name, text, href }: { ok: boolean; name: string; text: string; href: string }) => <li className="flex items-center justify-between gap-3"><span className="flex items-center gap-2"><span aria-hidden className={cx("size-2 rounded-full", ok ? "bg-mint" : "bg-line")} />{name}</span><Link href={href} className="truncate text-dim hover:text-fg">{text}</Link></li>;
