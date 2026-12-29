import { z } from "zod";
import { HttpError, route, uuid } from "@/server/http";
import { dropSecret, getSecret, putSecret } from "@/server/secrets";
import { getChannel } from "@/server/services/common";
import { getAccount } from "@/server/services/publishing";
import { adminDb, must, ok } from "@/server/supabase";

const body = z.object({ clientId: z.string().trim().min(10).max(200).regex(/^[\w.-]+\.apps\.googleusercontent\.com$/, "must be a Google OAuth client id ending in .apps.googleusercontent.com"), clientSecret: z.string().trim().min(10).max(200) });
const RECONNECT = "Reconnect YouTube for this channel";
/** The channel must be the user's and idle. A connected account was authorised for the old keys, so it has to sign in again. */
async function prepare(userId: string, raw: string | undefined) {
  const id = uuid.safeParse(raw); if (!id.success) throw new HttpError(404, "Channel not found");
  const channel = await getChannel(userId, id.data);
  if (must(await adminDb().from("episodes").select("id").eq("channel_id", channel.id).eq("status", "uploading").limit(1))[0]) throw new HttpError(409, "An upload is running on this channel. Wait for it to finish before changing its Google keys.");
  return channel;
}
async function expireAccount(channelId: string) { if (!(await getAccount(channelId))) return null; ok(await adminDb().from("youtube_accounts").update({ status: "reauth_required" }).eq("channel_id", channelId)); return RECONNECT; }

export const PUT = route({ body, rate: [10, 600] }, async ({ params, body, actor }) => {
  const channel = await prepare(actor.userId, params.id), db = adminDb();
  const unchanged = channel.google_client_id === body.clientId && (await getSecret(actor.userId, "google_client_secret", channel.id).catch(() => null)) === body.clientSecret;
  if (unchanged) return { ok: true, message: null }; // the same keys: the connection made with them still works
  // The id first: a secret saved without it is never used. If the secret cannot be saved, the old id comes back.
  ok(await db.from("channels").update({ google_client_id: body.clientId }).eq("id", channel.id));
  try { await putSecret(actor.userId, "google_client_secret", body.clientSecret, channel.id); }
  catch (e) { await db.from("channels").update({ google_client_id: channel.google_client_id }).eq("id", channel.id); throw e; }
  return { ok: true, message: await expireAccount(channel.id) };
});
export const DELETE = route({ rate: [10, 600] }, async ({ params, actor }) => {
  const channel = await prepare(actor.userId, params.id);
  ok(await adminDb().from("channels").update({ google_client_id: null }).eq("id", channel.id)); await dropSecret(actor.userId, "google_client_secret", channel.id);
  return { ok: true, message: await expireAccount(channel.id) };
});
