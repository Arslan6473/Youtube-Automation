import type { Metadata } from "next";
import { EpisodeActions } from "@/components/episode-actions";
import { EpisodePicker } from "@/components/episode-picker";
import { Player } from "@/components/player";
import { Empty, LinkButton, PageTitle } from "@/components/ui";
import { requirePage } from "@/server/page";
import { currentChannel } from "@/server/services/common";
import { playerData } from "@/server/services/player-data";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Animation Studio" };
export default async function Page({ searchParams }: { searchParams: Promise<{ episode?: string }> }) {
  const { db, user } = await requirePage(), channel = await currentChannel(user.id), { episode } = await searchParams, list = must(await db.from("episodes").select("id, title").eq("channel_id", channel.id).not("story", "is", null).order("created_at", { ascending: false }).limit(50)), id = list.find((e) => e.id === episode)?.id ?? list[0]?.id;
  if (!id) return <><PageTitle title="Animation Studio" /><Empty title="Nothing to animate yet" action={<LinkButton href="/generate" variant="primary">Generate episode</LinkButton>}>Scripts show up here as soon as they are written.</Empty></>;
  const [ep, yt] = await Promise.all([db.from("episodes").select("*").eq("id", id).single().then(must), db.from("youtube_accounts").select("status").eq("channel_id", channel.id).limit(1).then(must)]), data = await playerData(ep);
  return <><PageTitle title="Animation Studio">The preview draws with the same code as the final video, so what you see is what gets exported.</PageTitle><EpisodePicker path="/studio" value={id} episodes={list} />{data && <Player key={`${id}-${ep.updated_at}`} {...data} />}<div className="mt-6"><EpisodeActions compact id={id} title={ep.title ?? "Episode"} status={ep.status} failedStage={ep.failed_stage} canPublish={yt[0]?.status === "connected"} hasVideo={Boolean(ep.video_path)} openUpload={null} /></div></>;
}
