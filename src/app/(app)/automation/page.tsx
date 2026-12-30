import type { Metadata } from "next";
import { AutomationForm } from "@/components/automation-form";
import { ChannelCard } from "@/components/channel-card";
import { NotBuilt } from "@/components/not-built";
import { PageTitle } from "@/components/ui";
import { isBuilt } from "@/core/channels";
import { featureStatus } from "@/server/env";
import { requirePage } from "@/server/page";
import { currentChannel, listChannels, workerHealth } from "@/server/services/common";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Automation Settings" };
export default async function Page() {
  const { db, user } = await requirePage(), s = await currentChannel(user.id), [cast, yt, worker, channels] = await Promise.all([db.from("characters").select("slug, name, personality, appearance").eq("active", true).order("created_at").then(must), db.from("youtube_accounts").select("status, public_enabled").eq("channel_id", s.id).limit(1).then(must), workerHealth(), listChannels(user.id)]), f = featureStatus();
  return <><PageTitle title="Automation settings">One episode a day, on your schedule.</PageTitle><div className="space-y-6">{!isBuilt(s.kind) && <NotBuilt kind={s.kind} where="automation" />}<ChannelCard key={s.id + s.name + s.kind} id={s.id} name={s.name} kind={s.kind} only={channels.length <= 1} /><AutomationForm key={`${s.id}:${s.updated_at}`} initial={{ ...s, publish_time: s.publish_time.slice(0, 5) }} cast={cast} connected={yt[0]?.status === "connected"} publicEnabled={yt[0]?.public_enabled ?? false} worker={worker} dispatch={f.dispatch} cron={f.cron} /></div></>;
}
