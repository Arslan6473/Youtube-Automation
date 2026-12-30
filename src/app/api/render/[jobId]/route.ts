import { z } from "zod";
import { route, uuid } from "@/server/http";
import { completeRender, failRender, renderProgress, renderUploadUrls } from "@/server/services/render";

export const maxDuration = 120;
const stage = z.enum(["audio", "render", "validation"]);
const body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("progress"), token: uuid, stage, fraction: z.number().min(0).max(1), note: z.string().max(300) }),
  z.object({ op: z.literal("upload-urls"), token: uuid }),
  z.object({ op: z.literal("complete"), token: uuid, voiceNote: z.string().max(300).optional() }),
  z.object({ op: z.literal("fail"), token: uuid, stage, error: z.string().min(1).max(2000), permanent: z.boolean().optional() }),
]);
export const POST = route({ allow: ["user", "worker"], body }, async ({ actor, params, body }) => {
  const id = params.jobId!;
  switch (body.op) {
    case "progress": return renderProgress(actor, id, body.token, body);
    case "upload-urls": return renderUploadUrls(actor, id, body.token);
    case "complete": return completeRender(actor, id, body.token, body.voiceNote);
    case "fail": return failRender(actor, id, body.token, body.stage, body.error, body.permanent);
  }
});
