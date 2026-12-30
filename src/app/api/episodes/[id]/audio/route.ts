import { randomUUID } from "node:crypto";
import { z } from "zod";
import { LANGUAGES } from "@/core/vocab";
import { route } from "@/server/http";
import { getEpisode, log, removeFiles } from "@/server/services/common";
import { requeue, saveTake, takeLine } from "@/server/services/episodes";
import { adminDb, BUCKET, must } from "@/server/supabase";

const EXT = { "audio/wav": "wav", "audio/mpeg": "mp3", "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg" } as const;
const beat = z.string().regex(/^s\d{1,2}b\d{1,2}$/);
/** Step 1: where to upload a take. */
export const POST = route({ body: z.object({ beatId: beat, mime: z.enum(Object.keys(EXT) as [keyof typeof EXT]) }), rate: [200, 600] }, async ({ params, body, actor }) => {
  await takeLine(await getEpisode(actor.userId, params.id!), body.beatId);
  const path = `${actor.userId}/${params.id}/audio/${body.beatId}-${randomUUID()}.${EXT[body.mime]}`;
  return { path, url: must(await adminDb().storage.from(BUCKET).createSignedUploadUrl(path)).signedUrl };
});
/** Step 2: attach the uploaded take to the line. */
export const PUT = route({ body: z.object({ beatId: beat, path: z.string().max(300), source: z.enum(["generated", "recorded"]), durationSec: z.number().positive().max(30), spokenAs: z.enum(LANGUAGES).nullish() }) }, async ({ params, body, actor }) => {
  const ep = await getEpisode(actor.userId, params.id!);
  await saveTake(ep, body);
  if (body.source === "recorded") { await log(actor.userId, ep.id, "audio", "info", `Recorded line ${body.beatId}`); if (["awaiting_approval", "rejected", "failed"].includes(ep.status)) await requeue(actor.userId, ep.id); }
});
export const DELETE = route({ body: z.object({ beatId: beat }) }, async ({ params, body, actor }) => {
  const ep = await getEpisode(actor.userId, params.id!), gone = must(await adminDb().from("audio_assets").delete().eq("episode_id", ep.id).eq("beat_id", body.beatId).select("path"));
  await removeFiles(gone.map((g) => g.path));
});
