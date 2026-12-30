import { randomUUID } from "node:crypto";
import { z } from "zod";
import { takeProvider } from "@/core/tts-languages";
import { LANGUAGES } from "@/core/vocab";
import { HttpError, route } from "@/server/http";
import { channelOf, getCast, getEpisode, getStory, log, removeFiles } from "@/server/services/common";
import { audioFingerprint, recordingFingerprint, requeue } from "@/server/services/episodes";
import { adminDb, BUCKET, must, ok } from "@/server/supabase";

const EXT = { "audio/wav": "wav", "audio/mpeg": "mp3", "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg" } as const;
const beat = z.string().regex(/^s\d{1,2}b\d{1,2}$/);
async function line(userId: string, id: string, beatId: string) {
  const ep = await getEpisode(userId, id), story = await getStory(ep), [, s, b] = /^s(\d+)b(\d+)$/.exec(beatId)!, text = story?.scenes[+s!]?.beats[+b!];
  if (!text?.text) throw new HttpError(404, "That line does not exist");
  const cast = await getCast(ep), member = cast.find((c) => c.slug === text.character); if (!member) throw new HttpError(409, "The character for this line is missing");
  return { ep, text: text.text, member };
}
/** Step 1: where to upload a take. */
export const POST = route({ body: z.object({ beatId: beat, mime: z.enum(Object.keys(EXT) as [keyof typeof EXT]) }), rate: [200, 600] }, async ({ params, body, actor }) => {
  await line(actor.userId, params.id!, body.beatId);
  const path = `${actor.userId}/${params.id}/audio/${body.beatId}-${randomUUID()}.${EXT[body.mime]}`;
  return { path, url: must(await adminDb().storage.from(BUCKET).createSignedUploadUrl(path)).signedUrl };
});
/** Step 2: attach the uploaded take to the line. */
export const PUT = route({ body: z.object({ beatId: beat, path: z.string().max(300), source: z.enum(["generated", "recorded"]), durationSec: z.number().positive().max(30), spokenAs: z.enum(LANGUAGES).nullish() }) }, async ({ params, body, actor }) => {
  if (!body.path.startsWith(`${actor.userId}/${params.id}/audio/${body.beatId}-`) || body.path.includes("..")) throw new HttpError(400, "Unexpected file path");
  const { ep, text, member } = await line(actor.userId, params.id!, body.beatId), db = adminDb(), provider = (await channelOf(ep)).tts_provider;
  const old = must(await db.from("audio_assets").select("path").eq("episode_id", ep.id).eq("beat_id", body.beatId))[0];
  ok(await db.from("audio_assets").upsert({ user_id: actor.userId, episode_id: ep.id, beat_id: body.beatId, source: body.source, provider: body.source === "generated" ? takeProvider(provider, body.spokenAs && body.spokenAs !== ep.language ? body.spokenAs : null) : null, duration_sec: body.durationSec, path: body.path, fingerprint: body.source === "recorded" ? recordingFingerprint(text) : audioFingerprint(text, member, provider) }, { onConflict: "episode_id,beat_id" }));
  if (old && old.path !== body.path) await removeFiles([old.path]).catch(() => {});
  if (body.source === "recorded") { await log(actor.userId, ep.id, "audio", "info", `Recorded line ${body.beatId}`); if (["awaiting_approval", "rejected", "failed"].includes(ep.status)) await requeue(actor.userId, ep.id); }
});
export const DELETE = route({ body: z.object({ beatId: beat }) }, async ({ params, body, actor }) => {
  const ep = await getEpisode(actor.userId, params.id!), gone = must(await adminDb().from("audio_assets").delete().eq("episode_id", ep.id).eq("beat_id", body.beatId).select("path"));
  await removeFiles(gone.map((g) => g.path));
});
