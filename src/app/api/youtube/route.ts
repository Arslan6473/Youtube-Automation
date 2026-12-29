import { z } from "zod";
import { HttpError, route, uuid } from "@/server/http";
import { dropSecret } from "@/server/secrets";
import { getChannel } from "@/server/services/common";
import { dropLegacyToken, getAccount, googleConfig, reconcile, refreshToken, uploadRunning } from "@/server/services/publishing";
import { adminDb, must, ok } from "@/server/supabase";
import { revokeToken } from "@/server/youtube/oauth";

// Each call names the channel its page showed. The `channel` cookie may have moved on in another tab since.
const channelId = uuid;
export const DELETE = route({}, async ({ req, actor }) => {
  const id = channelId.safeParse(req.nextUrl.searchParams.get("channelId")); if (!id.success) throw new HttpError(400, "channelId: pick the channel to disconnect");
  const db = adminDb(), channel = await getChannel(actor.userId, id.data); if (!(await getAccount(channel.id))) return; // nothing connected, and never touch another channel's token
  if (await uploadRunning(channel.id)) throw new HttpError(409, "An upload is in progress. Wait for it to finish before disconnecting.");
  const t = await refreshToken(channel).catch(() => null); if (t) await revokeToken(await googleConfig(channel), t);
  await dropSecret(actor.userId, "youtube_refresh_token", channel.id); await dropLegacyToken(channel); ok(await db.from("youtube_accounts").delete().eq("channel_id", channel.id)); ok(await db.from("channels").update({ mode: "approval", privacy: "private" }).eq("id", channel.id));
});
/** Public publishing stays locked until one private upload has really succeeded. */
export const PATCH = route({ body: z.object({ channelId, publicEnabled: z.boolean() }) }, async ({ body, actor }) => {
  const channel = await getChannel(actor.userId, body.channelId), a = await getAccount(channel.id), db = adminDb(); if (!a) throw new HttpError(409, "Connect your YouTube channel first");
  if (body.publicEnabled && !must(await db.from("publishing_jobs").select("id, episodes!inner(channel_id)").eq("user_id", actor.userId).eq("episodes.channel_id", channel.id).eq("status", "published").gte("published_at", a.created_at).limit(1))[0]) throw new HttpError(409, "Publish one private test video first");
  ok(await db.from("youtube_accounts").update({ public_enabled: body.publicEnabled }).eq("id", a.id)); ok(await db.from("channels").update({ privacy: body.publicEnabled ? "public" : "private" }).eq("id", channel.id));
});
export const POST = route({ body: z.object({ channelId }), rate: [10, 600] }, async ({ body, actor }) => reconcile(await getChannel(actor.userId, body.channelId)));
