import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { Card, CardTitle, Empty, Notice, PageTitle } from "@/components/ui";
import { GoogleKeysCard } from "@/components/google-keys-card";
import { YoutubeControls } from "@/components/youtube-controls";
import { env, featureStatus } from "@/server/env";
import { requirePage } from "@/server/page";
import { currentChannel } from "@/server/services/common";
import { getSecret } from "@/server/secrets";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "YouTube Publishing" };
const LABEL = { queued: "Queued", uploading: "Uploading", published: "Published", failed: "Failed" };
export default async function Page({ searchParams }: { searchParams: Promise<{ error?: string; connected?: string }> }) {
  const { db, user } = await requirePage(), channel = await currentChannel(user.id), q = await searchParams, f = featureStatus(), mine = () => db.from("publishing_jobs").select("*, episodes!inner(title, channel_id)").eq("episodes.channel_id", channel.id);
  const account = must(await db.from("youtube_accounts").select("*").eq("channel_id", channel.id).limit(1))[0] ?? null, day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });
  // Upload jobs carry no channel column, so they are filtered through their episode. The quota counts this channel's uploads.
  const own = channel.google_client_id ? (await getSecret(user.id, "google_client_secret", channel.id).catch(() => null)) !== null : false, redirectUri = `${env.appUrl()}/api/youtube/callback`;
  const [jobs, test, recent] = await Promise.all([mine().order("created_at", { ascending: false }).limit(50).then(must), account ? mine().eq("status", "published").gte("published_at", account.created_at).limit(1).then(must) : [], mine().gte("published_at", new Date(new Date().getTime() - 26 * 3600_000).toISOString()).limit(200).then(must)]);
  const titles = new Map(jobs.map((j) => [j.episode_id, j.episodes.title])), tested = test.length > 0, today = recent.filter((j) => day.format(new Date(j.published_at!)) === day.format(new Date())).length;
  const stuck = jobs.some((j) => j.privacy === "public" && j.actual_privacy === "private" && j.status === "published" && (!j.publish_at || new Date(j.publish_at) < new Date()));
  return <><AutoRefresh active={jobs.some((j) => j.status === "uploading")} /><PageTitle title="YouTube publishing">Videos upload straight from your storage to YouTube. Your Google credentials stay encrypted on the server.</PageTitle>
    {q.error && <Notice tone="error" className="mb-4">{q.error.slice(0, 300)}</Notice>}{q.connected && account && <Notice tone="ok" className="mb-4">Connected to {account.channel_title}</Notice>}
    {stuck && <Notice tone="error" className="mb-4">You asked for public videos, but YouTube is keeping at least one private. Open it in YouTube Studio to see why, and read “Publishing publicly” in the README.</Notice>}
    <div className="grid gap-6 lg:grid-cols-[360px_1fr]"><div className="space-y-6"><Card><CardTitle>Channel</CardTitle><YoutubeControls channelId={channel.id} account={account && { title: account.channel_title, thumbnail: account.thumbnail_url, status: account.status, publicEnabled: account.public_enabled }} tested={tested} configured={f.encryption && (f.google || own)} redirectUri={redirectUri} /></Card>
      <GoogleKeysCard key={channel.id + String(channel.google_client_id)} channelId={channel.id} clientId={channel.google_client_id} own={own} shared={f.google} encryption={f.encryption} redirectUri={redirectUri} />
      <Card><CardTitle>Upload quota</CardTitle><p className="font-display text-3xl font-bold tabular-nums">{today} <span className="text-base font-normal text-dim">of 100 uploads today</span></p><p className="mt-2 text-sm text-dim">Google allows a new project 100 uploads a day and resets the count at midnight Pacific time. If the limit is reached, uploads wait and resume by themselves.</p></Card></div>
      <section><h2 className="mb-3 text-lg font-bold">Uploads</h2>{jobs.length === 0 ? <Empty title="No uploads yet">Approve a rendered episode and it appears here.</Empty> : <ul className="divide-y divide-line rounded-2xl border border-line bg-panel">{jobs.map((j) => <li key={j.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div className="min-w-0"><Link href={`/episodes/${j.episode_id}`} className="font-semibold hover:underline">{titles.get(j.episode_id) ?? "Episode"}</Link><p className="mt-0.5 text-xs text-dim">{LABEL[j.status]}{j.status === "published" ? `, ${j.actual_privacy ?? j.privacy}` : `, requested ${j.privacy}`}{j.bytes_total && j.status === "uploading" ? `, ${Math.round((j.bytes_sent / j.bytes_total) * 100)}%` : ""}</p>{j.error && <p className="mt-1 text-xs text-coral">{j.error}</p>}</div>{j.youtube_url && <a href={j.youtube_url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-sun hover:underline">Watch</a>}</li>)}</ul>}</section></div></>;
}
