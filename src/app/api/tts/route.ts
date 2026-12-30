import { z } from "zod";
import { GEMINI_VOICES } from "@/core/characters";
import { classifyGeminiFailure, geminiFailureMessage, retryAfter, speechPrompt, speechStyle, TTS_FAILURE_STATUS, URDU_NEEDS_GEMINI_KEY, type TtsFailure } from "@/core/tts-languages";
import { LANGUAGES } from "@/core/vocab";
import { env } from "@/server/env";
import { HttpError, route, uuid } from "@/server/http";
import { geminiKey } from "@/server/services/ai";
import { getChannel } from "@/server/services/common";
import { adminDb, must } from "@/server/supabase";

export const maxDuration = 120; // a batch of one character's lines can take Gemini over a minute
/** `channelId` picks whose Gemini key speaks: that channel's own, then the shared ones. */
/** Either one `text`, or several `lines` of one character, read in one request with long pauses so they can be cut apart again. */
const line = z.string().min(1).max(200);
const body = z.object({ text: line.optional(), lines: z.array(line).min(2).max(30).optional(), voice: z.enum(GEMINI_VOICES), language: z.enum(LANGUAGES), channelId: uuid.optional() }).refine((b) => !b.text !== !b.lines, "Send text or lines");
/** Proxies Gemini text to speech so the key stays on the server. Returns WAV. */
export const POST = route({ allow: ["user", "worker"], body, rate: [120, 600] }, async ({ body: b, actor }) => {
  const key = actor.kind === "user" ? await geminiKey(actor.userId, b.channelId ? (await getChannel(actor.userId, b.channelId)).id : null) : await workerKey(b.channelId);
  if (!key) throw new HttpError(409, b.language === "ur" ? URDU_NEEDS_GEMINI_KEY : "Gemini TTS needs a Gemini API key. Add one on the AI Providers page.", { reason: "no_key" });
  const words = b.lines ?? [b.text!], style = speechStyle(b.language, words.join(" "));
  const fail = (reason: TtsFailure, detail: string) => new HttpError(TTS_FAILURE_STATUS[reason], geminiFailureMessage(reason, detail), { reason });
  const res = await fetch(`${env.googleApi() ?? "https://generativelanguage.googleapis.com"}/v1beta/interactions`, { method: "POST", signal: AbortSignal.timeout(100_000), headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify({ model: process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts", input: [{ type: "user_input", content: [{ type: "text", text: speechPrompt(style, words) }] }], response_format: { type: "audio" }, generation_config: { speech_config: [{ voice: b.voice }] } }) }).catch((e: Error) => { throw fail("unavailable", e.name === "TimeoutError" ? "no answer within 100 seconds" : e.message); });
  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = String(raw?.error?.message ?? raw?.[0]?.error?.message ?? res.status), reason = classifyGeminiFailure(res.status, detail), e = fail(reason, detail), wait = retryAfter(raw, res.headers.get("retry-after"));
    if (reason === "quota") e.extra = { ...e.extra, detail: detail.slice(0, 300), ...(wait !== null ? { retryAfter: String(wait) } : {}) };
    throw e;
  }
  const audio = findAudio(raw); if (!audio) throw fail("no_audio", "");
  return new Response(toWav(Buffer.from(audio.data, "base64"), audio.mime), { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
});
/**
 * The worker renders for any account. For an episode's channel it uses that channel's keys like a person would;
 * otherwise the environment's key, else the first saved Gemini key that is shared by all of its owner's channels.
 */
async function workerKey(channelId: string | undefined) {
  const ch = channelId ? must(await adminDb().from("channels").select("id, user_id").eq("id", channelId).limit(1))[0] : null;
  if (channelId && !ch) throw new HttpError(404, "Channel not found");
  if (ch) return geminiKey(ch.user_id, ch.id);
  const r = env.aiKey("gemini") ? null : must(await adminDb().from("ai_providers").select("user_id").eq("kind", "gemini").eq("has_key", true).is("channel_id", null).limit(1))[0];
  return env.aiKey("gemini") ?? (r ? geminiKey(r.user_id) : null);
}

/** Finds the audio part wherever it sits in the reply, since this API is still in beta. */
function findAudio(v: unknown): { data: string; mime: string } | null {
  if (!v || typeof v !== "object") return null; const o = v as Record<string, unknown>, mime = o.mime_type ?? o.mimeType;
  if (typeof o.data === "string" && o.data.length > 200 && (o.type === "audio" || (typeof mime === "string" && mime.startsWith("audio/")))) return { data: o.data, mime: typeof mime === "string" ? mime : "audio/wav" };
  for (const c of Object.values(o)) { const hit = findAudio(c); if (hit) return hit; } return null;
}
function toWav(b: Buffer, mime: string): Uint8Array<ArrayBuffer> {
  if (b.subarray(0, 4).toString() === "RIFF") return new Uint8Array(b); const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000), h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + b.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(b.length, 40); return new Uint8Array(Buffer.concat([h, b]));
}
