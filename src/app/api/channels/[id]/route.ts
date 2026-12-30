import { z } from "zod";
import { CHANNEL_KINDS } from "@/core/channels";
import { HttpError, route, uuid } from "@/server/http";
import { dropSecret } from "@/server/secrets";
import { getChannel, listChannels } from "@/server/services/common";
import { getAccount, googleConfig, isOriginalChannel, refreshToken } from "@/server/services/publishing";
import { adminDb, must, ok } from "@/server/supabase";
import { revokeToken } from "@/server/youtube/oauth";

const mine = async (userId: string, raw: string | undefined) => { const id = uuid.safeParse(raw); if (!id.success) throw new HttpError(404, "Channel not found"); return getChannel(userId, id.data); };

/** Renames the channel or changes its kind. */
export const PATCH = route({ body: z.object({ name: z.string().trim().min(1).max(60).optional(), kind: z.enum(CHANNEL_KINDS).optional() }).refine((b) => b.name !== undefined || b.kind !== undefined, "Nothing to change") }, async ({ params, body, actor }) => {
  const channel = await mine(actor.userId, params.id);
  ok(await adminDb().from("channels").update({ name: body.name ?? channel.name, kind: body.kind ?? channel.kind }).eq("id", channel.id).eq("user_id", actor.userId));
});

export const DELETE = route({ rate: [10, 600] }, async ({ params, actor }) => {
  const db = adminDb(), channel = await mine(actor.userId, params.id);
  if ((await listChannels(actor.userId)).length <= 1) throw new HttpError(409, "You cannot delete your only channel");
  if (must(await db.from("episodes").select("id").eq("channel_id", channel.id).limit(1))[0]) throw new HttpError(409, "Delete this channel's episodes first");
  // Work out everything that needs the row before it is gone.
  const aiKeys = must(await db.from("ai_providers").select("id").eq("channel_id", channel.id).eq("has_key", true)).map((r) => r.id); // the rows go with the channel, their keys are removed below
  const original = await isOriginalChannel(channel), connected = (await getAccount(channel.id)) !== null;
  const token = connected ? await refreshToken(channel).catch(() => null) : null, config = token ? await googleConfig(channel).catch(() => null) : null;
  const { error } = await db.from("channels").delete().eq("id", channel.id).eq("user_id", actor.userId);
  if (error) { if (error.code === "23503") throw new HttpError(409, "Delete this channel's episodes first"); ok({ error }); }
  // The token saved before channels belonged to the original channel. Without it deleted, the next oldest channel could adopt it,
  // so it goes first and even when revoking or another clean-up fails.
  try { if (token && config) await revokeToken(config, token); }
  finally {
    try { if (original) await dropSecret(actor.userId, "youtube_refresh_token", ""); }
    finally {
      try { await dropSecret(actor.userId, "youtube_refresh_token", channel.id); await dropSecret(actor.userId, "google_client_secret", channel.id); }
      finally { for (const id of aiKeys) await dropSecret(actor.userId, "ai_api_key", id); }
    }
  }
});
