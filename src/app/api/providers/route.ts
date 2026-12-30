import { z } from "zod";
import { AI_PRESETS, checkBaseUrl } from "@/server/ai/providers";
import { env } from "@/server/env";
import { HttpError, route, uuid } from "@/server/http";
import { putSecret } from "@/server/secrets";
import { getChannel } from "@/server/services/common";
import { adminDb, must, ok } from "@/server/supabase";

const body = z.object({ kind: z.enum(["gemini", "groq", "openrouter", "openai_compatible", "mock"]), label: z.string().trim().min(1).max(60).optional(), baseUrl: z.string().trim().max(300).optional(), model: z.string().trim().max(120).optional(), apiKey: z.string().trim().max(400).optional(), channelId: uuid.nullish() });
/** With `channelId` the provider belongs to that channel only; without it every channel shares it. */
export const POST = route({ body, rate: [20, 600] }, async ({ body: b, actor }) => {
  if (b.kind === "mock" && env.isProduction()) throw new HttpError(400, "The mock writer is only available in development");
  const preset = b.kind === "mock" || b.kind === "openai_compatible" ? null : AI_PRESETS[b.kind];
  if (b.kind === "openai_compatible") { const bad = checkBaseUrl(b.baseUrl ?? "", env.isProduction()); if (bad) throw new HttpError(400, bad); if (!b.model) throw new HttpError(400, "Enter the model name"); }
  if (preset && !b.apiKey) throw new HttpError(400, "Paste an API key");
  const channelId = b.channelId ? (await getChannel(actor.userId, b.channelId)).id : null; // 404 for another user's channel
  const db = adminDb(), count = must(await db.from("ai_providers").select("id").eq("user_id", actor.userId)).length; if (count >= 10) throw new HttpError(400, "You can save up to 10 AI keys across all channels");
  const row = must(await db.from("ai_providers").insert({ user_id: actor.userId, channel_id: channelId, kind: b.kind, label: b.label ?? preset?.label ?? (b.kind === "mock" ? "Mock writer" : "Custom provider"), base_url: b.kind === "openai_compatible" ? b.baseUrl! : null, model: b.model || preset?.model || "mock", priority: (count + 1) * 10, has_key: Boolean(b.apiKey) }).select("id").single());
  if (b.apiKey) try { await putSecret(actor.userId, "ai_api_key", b.apiKey, row.id); } catch (e) { ok(await db.from("ai_providers").delete().eq("id", row.id)); throw e; }
  return { id: row.id };
});
