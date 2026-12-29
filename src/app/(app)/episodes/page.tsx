import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { EpisodeThumb } from "@/components/episode-thumb";
import { Empty, LinkButton, PageTitle, StatusPill } from "@/components/ui";
import { cx } from "@/lib/cx";
import { EPISODE_STATUSES, STATUS_LABELS, type EpisodeStatus } from "@/core/status";
import { CATEGORY_LABELS, type Category } from "@/core/vocab";
import { requirePage } from "@/server/page";
import { currentChannel, signedUrls } from "@/server/services/common";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Episodes" };
const PAGE = 20;
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const { db, user } = await requirePage(), channel = await currentChannel(user.id), q = await searchParams, status = EPISODE_STATUSES.find((s) => s === q.status), page = Math.max(1, Math.trunc(Number(q.page)) || 1);
  let query = db.from("episodes").select("id, title, summary, status, category, created_at, thumbnail_path, video_report, origin", { count: "exact" }).eq("channel_id", channel.id).order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1); if (status) query = query.eq("status", status);
  const res = await query, rows = must(res), total = res.count ?? rows.length, ids = rows.map((r) => r.id);
  const [thumbs, links] = await Promise.all([signedUrls(rows.flatMap((e) => e.thumbnail_path ?? [])), ids.length ? db.from("publishing_jobs").select("episode_id, youtube_url").in("episode_id", ids).not("youtube_url", "is", null).then(must) : []]);
  const href = (s?: EpisodeStatus, p = 1) => `/episodes?${new URLSearchParams({ ...(s ? { status: s } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;
  return <><AutoRefresh active={rows.some((r) => ["generating", "rendering", "uploading"].includes(r.status))} /><PageTitle title="Episodes" actions={<LinkButton href="/generate" variant="primary">Generate episode</LinkButton>} />
    <nav aria-label="Filter by status" className="mb-4 flex gap-1.5 overflow-x-auto pb-1">{[undefined, ...EPISODE_STATUSES].map((s) => <Link key={s ?? "all"} href={href(s)} aria-current={s === status ? "page" : undefined} className={cx("shrink-0 rounded-full px-3 py-1.5 text-sm", s === status ? "bg-fg font-semibold text-ink" : "text-dim hover:bg-raised hover:text-fg")}>{s ? STATUS_LABELS[s] : "All"}</Link>)}</nav>
    {rows.length === 0 ? <Empty title={status ? `Nothing is ${STATUS_LABELS[status].toLowerCase()}` : "No episodes yet"}>{status ? "Choose another filter to see the rest." : "Generate one to get started."}</Empty> :
      <div className="overflow-x-auto rounded-2xl border border-line bg-panel"><table className="w-full min-w-[640px] text-left text-sm"><thead className="text-xs text-dim"><tr className="border-b border-line">{["Episode", "Status", "Length", "Created", "YouTube"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-line">{rows.map((e) => { const yt = links.find((l) => l.episode_id === e.id)?.youtube_url; return <tr key={e.id} className="hover:bg-raised/60"><td className="px-4 py-3"><div className="flex items-center gap-3"><EpisodeThumb url={e.thumbnail_path ? thumbs[e.thumbnail_path] : undefined} className="w-9" /><div><Link href={`/episodes/${e.id}`} className="font-semibold hover:underline">{e.title ?? "Untitled episode"}</Link><p className="text-xs text-dim">{CATEGORY_LABELS[e.category as Category] ?? e.category}{e.origin === "scheduled" && ", scheduled"}</p></div></div></td><td className="px-4 py-3"><StatusPill status={e.status} /></td><td className="px-4 py-3 tabular-nums text-dim">{e.video_report ? `${Math.round(e.video_report.durationSec)}s` : ""}</td><td className="px-4 py-3 text-dim">{new Date(e.created_at).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}</td><td className="px-4 py-3">{yt && <a href={yt} target="_blank" rel="noreferrer" className="font-semibold text-sun hover:underline">Watch</a>}</td></tr>; })}</tbody></table></div>}
    {total > PAGE && <div className="mt-4 flex items-center justify-between text-sm text-dim"><span>Page {page} of {Math.ceil(total / PAGE)}</span><div className="flex gap-2">{page > 1 && <LinkButton href={href(status, page - 1)}>Newer</LinkButton>}{page * PAGE < total && <LinkButton href={href(status, page + 1)}>Older</LinkButton>}</div></div>}</>;
}
