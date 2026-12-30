import { z } from "zod";
import { isTimeZone } from "@/core/schedule";
import { CATEGORIES, isTechTopic, LANGUAGES, TECH_TOPICS, VIDEO } from "@/core/vocab";
import { KOKORO_URDU, providerForSettings, ttsLanguages } from "@/core/tts-languages";
import { HttpError, route, uuid } from "@/server/http";
import { getChannel, workerHealth } from "@/server/services/common";
import { getAccount } from "@/server/services/publishing";
import { adminDb, ok } from "@/server/supabase";

const body = z.object({
  enabled: z.boolean(), mode: z.enum(["approval", "automatic"]), publish_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), timezone: z.string().refine(isTimeZone, "Unknown time zone"), category: z.enum([...CATEGORIES, ...TECH_TOPICS, "mix"]), language: z.enum(LANGUAGES),
  duration_sec: z.number().int().min(VIDEO.minSec).max(VIDEO.maxSec), character_slugs: z.array(z.string().max(24)).max(8), tts_provider: z.enum(["kokoro", "gemini", "babble"]), privacy: z.enum(["private", "unlisted", "public"]), made_for_kids: z.boolean(), subtitles: z.boolean(),
  voice_volume: z.number().min(0).max(1.5), music_volume: z.number().min(0).max(1), sfx_volume: z.number().min(0).max(1), retention_days: z.number().int().min(1).max(60),
}).partial().extend({ channelId: uuid }); // the channel the page showed, not whichever one the cookie names now
export const PATCH = route({ body }, async ({ body: { channelId, ...b }, actor }) => {
  const channel = await getChannel(actor.userId, channelId), next = { ...channel, ...b };
  // A tech channel takes "mix" or a tech topic, any other channel "mix" or a comedy category. A mismatch is refused rather than saved.
  if (b.category && b.category !== "mix" && isTechTopic(b.category) !== (channel.kind === "tech")) throw new HttpError(400, channel.kind === "tech" ? "A tech channel takes a tech topic, or Surprise me" : "Tech topics are for tech channels. Choose a comedy category, or Surprise me");
  if (channel.kind !== "tech" && next.character_slugs.length === 1) throw new HttpError(400, "Choose at least two characters, or none to use everyone");
  // Kokoro has no Urdu: asking for both is refused, and a Kokoro channel switched to Urdu moves to Gemini.
  const voice = providerForSettings(next.language, next.tts_provider, b.tts_provider !== undefined);
  if (!voice) throw new HttpError(400, KOKORO_URDU);
  if (voice !== next.tts_provider) b.tts_provider = next.tts_provider = voice;
  if (!ttsLanguages[next.tts_provider].includes(next.language)) throw new HttpError(400, "The selected voice provider cannot speak this language. Choose Gemini TTS or the babble voice.");
  if (next.enabled && next.mode === "automatic") {
    const w = await workerHealth(); if (!w.ready) throw new HttpError(409, `Automatic mode needs a working cloud renderer. ${w.detail}.`);
    if ((await getAccount(channel.id))?.status !== "connected") throw new HttpError(409, "Connect your YouTube channel before turning on automatic mode");
  }
  if (b.privacy && b.privacy !== "private" && !(await getAccount(channel.id))?.public_enabled) throw new HttpError(409, "Enable public publishing on the YouTube page first");
  ok(await adminDb().from("channels").update(b).eq("id", channel.id).eq("user_id", actor.userId));
  return { tts_provider: next.tts_provider };
});
