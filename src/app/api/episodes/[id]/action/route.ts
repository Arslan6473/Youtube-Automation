import { z } from "zod";
import { HttpError, route } from "@/server/http";
import { generateStory, reject, requeue } from "@/server/services/episodes";
import { getEpisode } from "@/server/services/common";
import { enqueuePublish } from "@/server/services/publishing";

export const maxDuration = 300;
/** retry resumes at whichever stage failed. */
export const POST = route({ body: z.object({ action: z.enum(["approve", "reject", "rerender", "retry"]) }), rate: [30, 600] }, async ({ params, body, actor }) => {
  const id = params.id!, u = actor.userId;
  if (body.action === "approve") return { publishingJobId: (await enqueuePublish(u, id)).id };
  if (body.action === "reject") return reject(u, id);
  if (body.action === "rerender") { await requeue(u, id); return { next: "render" }; }
  const ep = await getEpisode(u, id);
  if (ep.status === "pending" || (ep.status === "failed" && (ep.failed_stage === "story" || ep.failed_stage === "scenes"))) { await generateStory(u, id); return { next: "render" }; }
  if (ep.status !== "failed") throw new HttpError(409, "Only failed episodes can be retried");
  if (ep.failed_stage === "upload" && ep.video_path) return { publishingJobId: (await enqueuePublish(u, id)).id };
  await requeue(u, id); return { next: "render" };
});
