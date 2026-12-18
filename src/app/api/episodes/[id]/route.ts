import { z } from "zod";
import { route } from "@/server/http";
import { deleteEpisode, editLines, editMetadata } from "@/server/services/episodes";

const body = z.object({
  lines: z.record(z.string().regex(/^s\d+b\d+$/), z.string().trim().min(1).max(160)).optional(),
  metadata: z.object({ title: z.string().trim().min(1).max(100), description: z.string().trim().max(1200), tags: z.array(z.string().max(60)).max(20), hashtags: z.array(z.string().max(40)).max(8) }).optional(),
});
export const PATCH = route({ body }, async ({ params, body, actor }) => {
  if (body.metadata) await editMetadata(actor.userId, params.id!, body.metadata);
  if (body.lines) await editLines(actor.userId, params.id!, body.lines);
});
export const DELETE = route({}, ({ params, actor }) => deleteEpisode(actor.userId, params.id!));
