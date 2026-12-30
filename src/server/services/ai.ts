import "server-only";
import { orderForChannel } from "@/core/channels";
import { AI_PRESETS, chatProvider, mockProvider, type AiProvider } from "../ai/providers";
import type { AiProviderRow } from "../db/types";
import { env } from "../env";
import { getSecret } from "../secrets";
import { adminDb, must } from "../supabase";

const presetUrl = (kind: keyof typeof AI_PRESETS) => (kind === "gemini" && env.googleApi() ? `${env.googleApi()}/v1beta/openai` : AI_PRESETS[kind].baseUrl);

export async function buildProvider(row: Pick<AiProviderRow, "id" | "user_id" | "kind" | "label" | "base_url" | "model" | "has_key">): Promise<AiProvider> {
  if (row.kind === "mock") { if (env.isProduction()) throw new Error("The mock writer is disabled in production"); return mockProvider; }
  const preset = row.kind === "openai_compatible" ? null : AI_PRESETS[row.kind];
  const apiKey = (row.has_key ? await getSecret(row.user_id, "ai_api_key", row.id) : null) ?? (preset && row.kind !== "openai_compatible" ? env.aiKey(row.kind) ?? null : null);
  if (!apiKey && preset) throw new Error(`${row.label} has no API key`);
  return chatProvider({ label: row.label, baseUrl: row.kind === "openai_compatible" ? row.base_url! : presetUrl(row.kind), model: row.model, apiKey, extra: preset?.extra });
}

/** Gemini's main model is often "experiencing high demand" on the free tier. Its lighter model then takes over, with the same key. */
const geminiBackup = (apiKey: string, label: string) => chatProvider({ label: `${label} (Flash-Lite backup)`, baseUrl: presetUrl("gemini"), model: AI_PRESETS.gemini.backupModel, apiKey, extra: AI_PRESETS.gemini.extra });

/** A channel's own switched-on providers by priority, then the shared ones. With none, keys in the server environment are used. */
export async function providersFor(userId: string, channelId: string): Promise<{ providers: AiProvider[]; skipped: string[] }> {
  const rows = orderForChannel(must(await adminDb().from("ai_providers").select("*").eq("user_id", userId)), channelId);
  const providers: AiProvider[] = [], skipped: string[] = [];
  for (const r of rows) try {
    providers.push(await buildProvider(r));
    if (r.kind === "gemini" && r.model === AI_PRESETS.gemini.model) { const k = (r.has_key ? await getSecret(r.user_id, "ai_api_key", r.id) : null) ?? env.aiKey("gemini"); if (k) providers.push(geminiBackup(k, r.label)); }
  } catch (e) { skipped.push((e as Error).message); }
  if (!rows.length) for (const kind of ["gemini", "groq", "openrouter"] as const) {
    const apiKey = env.aiKey(kind), p = AI_PRESETS[kind]; if (!apiKey) continue;
    providers.push(chatProvider({ label: p.label, baseUrl: presetUrl(kind), model: p.model, apiKey, extra: p.extra }));
    if (kind === "gemini") providers.push(geminiBackup(apiKey, p.label));
  }
  if (!providers.length && !env.isProduction()) providers.push(mockProvider);
  return { providers, skipped };
}

/**
 * Finds a Gemini key for text to speech, in the same order as story writing: the channel's own keys, then the shared ones,
 * then the environment. Switched-off providers still lend their key, last, as they did before channels.
 * Without a channel (a voice test outside any episode) the shared keys come first, then any of the user's.
 */
export async function geminiKey(userId: string, channelId?: string | null): Promise<string | null> {
  const rows = must(await adminDb().from("ai_providers").select("id, channel_id, enabled, priority, created_at").eq("user_id", userId).eq("kind", "gemini").eq("has_key", true));
  const ordered = orderForChannel(rows, channelId ?? null, { keepDisabled: true }), tried = channelId ? ordered : [...ordered, ...rows.filter((r) => !ordered.includes(r))];
  for (const r of tried) { const k = await getSecret(userId, "ai_api_key", r.id); if (k) return k; }
  return env.aiKey("gemini") ?? null;
}
