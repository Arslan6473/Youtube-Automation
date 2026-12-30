import type { Metadata } from "next";
import { ProviderManager } from "@/components/provider-manager";
import { PageTitle } from "@/components/ui";
import { AI_PRESETS } from "@/server/ai/providers";
import { env, featureStatus } from "@/server/env";
import { requirePage } from "@/server/page";
import { currentChannel, listChannels } from "@/server/services/common";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "AI Providers" };
export default async function Page() {
  const { db, user } = await requirePage(), [channel, channels, rows] = await Promise.all([currentChannel(user.id), listChannels(user.id), db.from("ai_providers").select("id, channel_id, kind, label, model, enabled, has_key, last_test_ok, last_test_message, priority").order("priority").order("created_at").then(must)]);
  return <><PageTitle title="AI providers">These write your stories, and a Gemini key also speaks the Gemini voices. The current channel&apos;s own providers are tried first, then the shared ones: the first one that is switched on is used, and the next takes over if it fails or runs out of free quota.</PageTitle><ProviderManager key={channel.id} own={rows.filter((r) => r.channel_id === channel.id)} shared={rows.filter((r) => r.channel_id === null)} channel={{ id: channel.id, name: channel.name }} multi={channels.length > 1} presets={Object.entries(AI_PRESETS).map(([kind, p]) => ({ kind: kind as keyof typeof AI_PRESETS, label: p.label, model: p.model, keyUrl: p.keyUrl, envKey: Boolean(env.aiKey(kind as keyof typeof AI_PRESETS)) }))} encryption={featureStatus().encryption} development={!env.isProduction()} /></>;
}
