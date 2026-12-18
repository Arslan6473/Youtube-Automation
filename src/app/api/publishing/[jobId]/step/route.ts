import { route } from "@/server/http";
import { publishStep } from "@/server/services/publishing";
export const maxDuration = 120;
export const POST = route({ allow: ["user", "worker"] }, async ({ actor, params }) => {
  const j = await publishStep(params.jobId!, actor.kind === "user" ? actor.userId : undefined);
  return { status: j.status, sent: j.bytes_sent, total: j.bytes_total, error: j.error, url: j.youtube_url, waitUntil: j.lease_until };
});
