import { z } from "zod";
import { HttpError, route } from "@/server/http";
import { dropSecret, putSecret } from "@/server/secrets";
import { buildProvider } from "@/server/services/ai";
import { adminDb, must, ok } from "@/server/supabase";

export const maxDuration = 60;
const own = async (userId: string, id: string) => { const r = must(await adminDb().from("ai_providers").select("*").eq("id", id).eq("user_id", userId).limit(1))[0]; if (!r) throw new HttpError(404, "Provider not found"); return r; };
export const PATCH = route({ body: z.object({ enabled: z.boolean().optional(), model: z.string().trim().min(1).max(120).optional(), apiKey: z.string().trim().min(1).max(400).optional(), makeFirst: z.literal(true).optional() }) }, async ({ params, body, actor }) => {
  const r = await own(actor.userId, params.id!), db = adminDb(); if (body.apiKey) await putSecret(actor.userId, "ai_api_key", body.apiKey, r.id);
  const first = body.makeFirst ? (must(await db.from("ai_providers").select("priority").eq("user_id", actor.userId).order("priority").limit(1))[0]?.priority ?? 10) - 1 : r.priority;
  ok(await db.from("ai_providers").update({ enabled: body.enabled ?? r.enabled, model: body.model ?? r.model, has_key: r.has_key || Boolean(body.apiKey), priority: first, ...(body.model || body.apiKey ? { last_test_at: null, last_test_ok: null, last_test_message: null } : {}) }).eq("id", r.id));
});
export const DELETE = route({}, async ({ params, actor }) => { const r = await own(actor.userId, params.id!); await dropSecret(actor.userId, "ai_api_key", r.id); ok(await adminDb().from("ai_providers").delete().eq("id", r.id)); });
/** Sends one tiny real request. */
export const POST = route({ rate: [20, 600] }, async ({ params, actor }) => {
  const r = await own(actor.userId, params.id!), t = Date.now(); let passed = true, message: string;
  try { const reply = await (await buildProvider(r)).complete([{ role: "system", content: "Reply with JSON only." }, { role: "user", content: 'Return {"ok":true} as JSON.' }], null, AbortSignal.timeout(45_000)); if (!reply.includes("{")) throw new Error("It answered, but not with JSON. Choose another model."); message = `Working. Replied in ${((Date.now() - t) / 1000).toFixed(1)}s`; }
  catch (e) { passed = false; message = (e as Error).message; }
  ok(await adminDb().from("ai_providers").update({ last_test_at: new Date().toISOString(), last_test_ok: passed, last_test_message: message.slice(0, 400) }).eq("id", r.id)); return { ok: passed, message };
});
