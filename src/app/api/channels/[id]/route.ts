import { z } from "zod";
import { CHANNEL_KINDS } from "@/core/channels";
import type { EpisodeStatus } from "@/core/status";
import { HttpError, route, uuid } from "@/server/http";
import { dropSecret } from "@/server/secrets";
import { getChannel, listChannels } from "@/server/services/common";
import { getAccount, googleConfig, isOriginalChannel, refreshToken } from "@/server/services/publishing";
import { adminDb, must, ok } from "@/server/supabase";
import { revokeToken } from "@/server/youtube/oauth";

const OPEN: EpisodeStatus[] = ["pending", "generating", "ready_to_render", "rendering", "awaiting_approval", "uploading"];
const mine = async (userId: string, raw: string | undefined) => { const id = uuid.safeParse(raw); if (!id.success) throw new HttpError(404, "Channel not found"); return getChannel(userId, id.data); };

/** Renames the channel or changes its kind. */
export const PATCH = route({ body: z.object({ name: z.string().trim().min(1).max(60).optional(), kind: z.enum(CHANNEL_KINDS).optional() }).refine((b) => b.name !== undefined || b.kind !== undefined, "Nothing to change") }, async ({ params, body, actor }) => {
  const channel = await mine(actor.userId, params.id), db = adminDb();
  // An open episode would still be written, rendered or published as the old kind, and a pending one would hold its day forever.
  if (body.kind && body.kind !== channel.kind) {
    const open = must(await db.from("episodes").select("id").eq("channel_id", channel.id).in("status", OPEN).limit(1))[0];
    const uploading = must(await db.from("publishing_jobs").select("id, episodes!inner(channel_id)").eq("episodes.channel_id", channel.id).in("status", ["queued", "uploading"]).limit(1))[0];
    if (open || uploading) throw new HttpError(409, "Finish or delete this channel's open episodes first");
  }
  ok(await db.from("channels").update({ name: body.name ?? channel.name, kind: body.kind ?? channel.kind }).eq("id", channel.id).eq("user_id", actor.userId));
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
      finally { for (const id of aiKeys) await dropSecret(actor.userId, "ai_api_key", id); await dropOrphanAiKeys(actor.userId).catch(() => {}); }
    }
  }
});

/** Best effort: a key added to the channel while it was being deleted lost its row with the channel; remove such keys too. */
async function dropOrphanAiKeys(userId: string) {
  const db = adminDb(), rows = new Set(must(await db.from("ai_providers").select("id").eq("user_id", userId)).map((r) => r.id));
  for (const s of must(await db.from("user_secrets").select("ref").eq("user_id", userId).eq("kind", "ai_api_key"))) if (!rows.has(s.ref)) await dropSecret(userId, "ai_api_key", s.ref);
}
