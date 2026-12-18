import type { Metadata } from "next";
import { ProviderManager } from "@/components/provider-manager";
import { PageTitle } from "@/components/ui";
import { AI_PRESETS } from "@/server/ai/providers";
import { env, featureStatus } from "@/server/env";
import { requirePage } from "@/server/page";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "AI Providers" };
export default async function Page() {
  const { db } = await requirePage(), rows = must(await db.from("ai_providers").select("id, kind, label, model, enabled, has_key, last_test_ok, last_test_message, priority").order("priority").order("created_at"));
  return <><PageTitle title="AI providers">These write your stories. The first one that is switched on is used, and the next takes over if it fails or runs out of free quota.</PageTitle><ProviderManager rows={rows} presets={Object.entries(AI_PRESETS).map(([kind, p]) => ({ kind: kind as keyof typeof AI_PRESETS, label: p.label, model: p.model, keyUrl: p.keyUrl, envKey: Boolean(env.aiKey(kind as keyof typeof AI_PRESETS)) }))} encryption={featureStatus().encryption} development={!env.isProduction()} /></>;
}
