import { z } from "zod";
import { CATEGORIES, LANGUAGES, VIDEO } from "@/core/vocab";
import { route, uuid } from "@/server/http";
import { getChannel } from "@/server/services/common";
import { createEpisode, generateStory } from "@/server/services/episodes";

export const maxDuration = 300;
const body = z.object({ category: z.enum([...CATEGORIES, "mix"]), language: z.enum(LANGUAGES), durationSec: z.number().int().min(VIDEO.minSec).max(VIDEO.maxSec), characters: z.array(z.string().max(24)).max(8), premise: z.string().trim().max(400).nullish(), channelId: uuid });
export const POST = route({ body, rate: [10, 600] }, async ({ body, actor }) => {
  const ep = (await createEpisode(actor.userId, { ...body, channelId: (await getChannel(actor.userId, body.channelId)).id }))!;
  return { id: (await generateStory(actor.userId, ep.id)).id };
});
