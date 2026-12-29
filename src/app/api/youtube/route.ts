import { z } from "zod";
import { HttpError, route } from "@/server/http";
import { dropSecret } from "@/server/secrets";
import { currentChannel } from "@/server/services/common";
import { dropLegacyToken, getAccount, googleConfig, reconcile, refreshToken } from "@/server/services/publishing";
import { adminDb, must, ok } from "@/server/supabase";
import { revokeToken } from "@/server/youtube/oauth";

export const DELETE = route({}, async ({ actor }) => {
  const db = adminDb(), channel = await currentChannel(actor.userId); if (!(await getAccount(channel.id))) return; // nothing connected, and never touch another channel's token
  if (must(await db.from("episodes").select("id").eq("channel_id", channel.id).eq("status", "uploading").limit(1))[0]) throw new HttpError(409, "An upload is in progress. Wait for it to finish before disconnecting.");
  const t = await refreshToken(channel).catch(() => null); if (t) await revokeToken(await googleConfig(channel), t);
  await dropSecret(actor.userId, "youtube_refresh_token", channel.id); await dropLegacyToken(channel); ok(await db.from("youtube_accounts").delete().eq("channel_id", channel.id)); ok(await db.from("channels").update({ mode: "approval", privacy: "private" }).eq("id", channel.id));
});
/** Public publishing stays locked until one private upload has really succeeded. */
export const PATCH = route({ body: z.object({ publicEnabled: z.boolean() }) }, async ({ body, actor }) => {
  const channel = await currentChannel(actor.userId), a = await getAccount(channel.id), db = adminDb(); if (!a) throw new HttpError(409, "Connect your YouTube channel first");
  if (body.publicEnabled && !must(await db.from("publishing_jobs").select("id, episodes!inner(channel_id)").eq("user_id", actor.userId).eq("episodes.channel_id", channel.id).eq("status", "published").gte("published_at", a.created_at).limit(1))[0]) throw new HttpError(409, "Publish one private test video first");
  ok(await db.from("youtube_accounts").update({ public_enabled: body.publicEnabled }).eq("id", a.id)); ok(await db.from("channels").update({ privacy: body.publicEnabled ? "public" : "private" }).eq("id", channel.id));
});
export const POST = route({ rate: [10, 600] }, async ({ actor }) => reconcile(await currentChannel(actor.userId)));
