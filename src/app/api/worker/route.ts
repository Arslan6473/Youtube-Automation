import { z } from "zod";
import { route, type Actor } from "@/server/http";
import { dispatchWorker, runDaily } from "@/server/services/automation";
import { adminDb, ok } from "@/server/supabase";

export const maxDuration = 300;
/** Called by the cloud renderer: reports its encoder check, then makes sure today's episode exists. */
export const POST = route({ allow: ["worker"] as ("user" | "worker")[], body: z.object({ healthy: z.boolean(), detail: z.string().max(300), since: z.string().datetime().optional() }) }, async ({ body }: { body: { healthy: boolean; detail: string; since?: string }; actor: Actor }) => {
  ok(await adminDb().from("worker_status").upsert({ name: "github-actions", healthy: body.healthy, detail: body.detail, last_seen_at: new Date().toISOString() }, { onConflict: "name" }));
  // `since` is the renderer's run start; a value more than an hour off from now is ignored (the call then uses its own start time).
  const t = body.since ? Date.parse(body.since) : NaN, since = Math.abs(Date.now() - t) <= 3_600_000 ? body.since : undefined;
  return runDaily(new Date(), undefined, since);
});
/** "Render in the cloud now" in the dashboard. */
export const PUT = route({ rate: [6, 600] }, () => dispatchWorker());
