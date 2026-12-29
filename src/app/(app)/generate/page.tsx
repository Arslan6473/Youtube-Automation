import type { Metadata } from "next";
import { GenerateForm } from "@/components/generate-form";
import { PageTitle } from "@/components/ui";
import { requirePage } from "@/server/page";
import { currentChannel } from "@/server/services/common";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Generate Episode" };
export default async function Page() {
  const { db, user } = await requirePage(), [cast, { id, category, language, duration_sec }] = await Promise.all([db.from("characters").select("slug, name, personality, appearance").eq("active", true).order("created_at").then(must), currentChannel(user.id)]), s = { category, language, duration_sec };
  return <><PageTitle title="Generate episode">The writer drafts a script for your cast, checks it against every earlier episode, and hands it to the animator.</PageTitle><GenerateForm key={id} channelId={id} cast={cast} defaults={s} /></>;
}
