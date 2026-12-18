import type { Metadata } from "next";
import { GenerateForm } from "@/components/generate-form";
import { PageTitle } from "@/components/ui";
import { requirePage } from "@/server/page";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Generate Episode" };
export default async function Page() {
  const { db } = await requirePage(), [cast, s] = await Promise.all([db.from("characters").select("slug, name, personality, appearance").eq("active", true).order("created_at").then(must), db.from("automation_settings").select("category, language, duration_sec").single().then(must)]);
  return <><PageTitle title="Generate episode">The writer drafts a script for your cast, checks it against every earlier episode, and hands it to the animator.</PageTitle><GenerateForm cast={cast} defaults={s} /></>;
}
