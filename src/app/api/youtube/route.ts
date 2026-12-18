import { z } from "zod";
import { HttpError, route } from "@/server/http";
import { dropSecret, getSecret } from "@/server/secrets";
import { getAccount, googleConfig, reconcile } from "@/server/services/publishing";
import { adminDb, must, ok } from "@/server/supabase";
import { revokeToken } from "@/server/youtube/oauth";

export const DELETE = route({}, async ({ actor }) => {
  const db = adminDb(); if (must(await db.from("publishing_jobs").select("id").eq("user_id", actor.userId).in("status", ["queued", "uploading"]).limit(1))[0]) throw new HttpError(409, "An upload is in progress. Wait for it to finish before disconnecting.");
  const t = await getSecret(actor.userId, "youtube_refresh_token").catch(() => null); if (t) await revokeToken(googleConfig(), t);
  await dropSecret(actor.userId, "youtube_refresh_token"); ok(await db.from("youtube_accounts").delete().eq("user_id", actor.userId)); ok(await db.from("automation_settings").update({ mode: "approval", privacy: "private" }).eq("user_id", actor.userId));
});
/** Public publishing stays locked until one private upload has really succeeded. */
export const PATCH = route({ body: z.object({ publicEnabled: z.boolean() }) }, async ({ body, actor }) => {
  const a = await getAccount(actor.userId), db = adminDb(); if (!a) throw new HttpError(409, "Connect your YouTube channel first");
  if (body.publicEnabled && !must(await db.from("publishing_jobs").select("id").eq("user_id", actor.userId).eq("status", "published").gte("published_at", a.created_at).limit(1))[0]) throw new HttpError(409, "Publish one private test video first");
  ok(await db.from("youtube_accounts").update({ public_enabled: body.publicEnabled }).eq("id", a.id)); ok(await db.from("automation_settings").update({ privacy: body.publicEnabled ? "public" : "private" }).eq("user_id", actor.userId));
});
export const POST = route({ rate: [10, 600] }, ({ actor }) => reconcile(actor.userId));
