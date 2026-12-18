import { z } from "zod";
import { route, uuid } from "@/server/http";
import { claimRender } from "@/server/services/render";
export const POST = route({ allow: ["user", "worker"], body: z.object({ episodeId: uuid.optional() }) }, async ({ actor, body }) => ({ job: await claimRender(actor, body.episodeId) }));
