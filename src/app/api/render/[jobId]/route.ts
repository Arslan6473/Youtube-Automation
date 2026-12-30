import { z } from "zod";
import { route, uuid } from "@/server/http";
import { LANGUAGES } from "@/core/vocab";
import { completeRender, failRender, renderProgress, renderTake, renderTakeUrl, renderUploadUrls } from "@/server/services/render";

export const maxDuration = 120;
const stage = z.enum(["audio", "render", "validation"]), beatId = z.string().regex(/^s\d{1,2}b\d{1,2}$/);
const body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("progress"), token: uuid, stage, fraction: z.number().min(0).max(1), note: z.string().max(300) }),
  z.object({ op: z.literal("upload-urls"), token: uuid }),
  z.object({ op: z.literal("complete"), token: uuid, voiceNote: z.string().max(300).optional() }),
  z.object({ op: z.literal("fail"), token: uuid, stage, error: z.string().min(1).max(2000), permanent: z.boolean().optional(), quota: z.boolean().optional() }),
  z.object({ op: z.literal("take-url"), token: uuid, beatId }),
  z.object({ op: z.literal("take"), token: uuid, beatId, path: z.string().max(300), durationSec: z.number().positive().max(30), spokenAs: z.enum(LANGUAGES).nullish() }),
]);
export const POST = route({ allow: ["user", "worker"], body }, async ({ actor, params, body }) => {
  const id = params.jobId!;
  switch (body.op) {
    case "progress": return renderProgress(actor, id, body.token, body);
    case "upload-urls": return renderUploadUrls(actor, id, body.token);
    case "complete": return completeRender(actor, id, body.token, body.voiceNote);
    case "fail": return failRender(actor, id, body.token, body.stage, body.error, body.permanent, body.quota);
    case "take-url": return renderTakeUrl(actor, id, body.token, body.beatId);
    case "take": return renderTake(actor, id, body.token, body);
  }
});
