import type { Metadata } from "next";
import { GenerateForm } from "@/components/generate-form";
import { NotBuilt } from "@/components/not-built";
import { PageTitle } from "@/components/ui";
import { isBuilt } from "@/core/channels";
import { requirePage } from "@/server/page";
import { currentChannel } from "@/server/services/common";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Generate Episode" };
export default async function Page() {
  const { db, user } = await requirePage(), { id, kind, category, language, duration_sec } = await currentChannel(user.id), s = { category, language, duration_sec };
  if (!isBuilt(kind)) return <><PageTitle title="Generate episode" /><NotBuilt kind={kind} where="generate" /></>;
  // A tech explainer has a narrator and no cast, so the characters are not loaded.
  if (kind === "tech") return <><PageTitle title="Generate episode">The writer drafts a narrated explainer on one idea, checks it against every earlier episode, and hands it to the animator for motion graphics.</PageTitle><GenerateForm key={id} channelId={id} tech cast={[]} defaults={s} /></>;
  const cast = await db.from("characters").select("slug, name, personality, appearance").eq("active", true).order("created_at").then(must);
  return <><PageTitle title="Generate episode">The writer drafts a script for your cast, checks it against every earlier episode, and hands it to the animator.</PageTitle><GenerateForm key={id} channelId={id} tech={false} cast={cast} defaults={s} /></>;
}

