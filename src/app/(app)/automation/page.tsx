import type { Metadata } from "next";
import { AutomationForm } from "@/components/automation-form";
import { PageTitle } from "@/components/ui";
import { featureStatus } from "@/server/env";
import { requirePage } from "@/server/page";
import { currentChannel, workerHealth } from "@/server/services/common";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Automation Settings" };
export default async function Page() {
  const { db, user } = await requirePage(), s = await currentChannel(user.id), [cast, yt, worker] = await Promise.all([db.from("characters").select("slug, name, personality, appearance").eq("active", true).order("created_at").then(must), db.from("youtube_accounts").select("status, public_enabled").eq("channel_id", s.id).limit(1).then(must), workerHealth()]), f = featureStatus();
  return <><PageTitle title="Automation settings">One episode a day, on your schedule.</PageTitle><AutomationForm key={s.updated_at} initial={{ ...s, publish_time: s.publish_time.slice(0, 5) }} cast={cast} connected={yt[0]?.status === "connected"} publicEnabled={yt[0]?.public_enabled ?? false} worker={worker} dispatch={f.dispatch} cron={f.cron} /></>;
}
