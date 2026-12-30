import { z } from "zod";
import { isBuilt, NOT_BUILT_NOTICE } from "@/core/channels";
import { KOKORO_URDU } from "@/core/tts-languages";
import { CATEGORIES, LANGUAGES, TECH_TOPICS, VIDEO } from "@/core/vocab";
import { HttpError, route, uuid } from "@/server/http";
import { getChannel } from "@/server/services/common";
import { createEpisode, generateStory } from "@/server/services/episodes";

export const maxDuration = 300;
const body = z.object({ category: z.enum([...CATEGORIES, ...TECH_TOPICS, "mix"]), language: z.enum(LANGUAGES), durationSec: z.number().int().min(VIDEO.minSec).max(VIDEO.maxSec), characters: z.array(z.string().max(24)).max(8), premise: z.string().trim().max(400).nullish(), channelId: uuid });
export const POST = route({ body, rate: [10, 600] }, async ({ body, actor }) => {
  const channel = await getChannel(actor.userId, body.channelId); if (!isBuilt(channel.kind)) throw new HttpError(409, `${NOT_BUILT_NOTICE}. This channel makes no episodes yet.`);
  if (body.language === "ur" && channel.tts_provider === "kokoro") throw new HttpError(400, `${KOKORO_URDU} Change the voice provider on the Audio Studio or Automation page.`);
  const ep = (await createEpisode(actor.userId, { ...body, channelId: channel.id }))!;
  return { id: (await generateStory(actor.userId, ep.id)).id };
});
