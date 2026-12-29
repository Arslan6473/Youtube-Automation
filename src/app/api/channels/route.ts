import { z } from "zod";
import { BUILT_KINDS, CHANNEL_KINDS, MAX_CHANNELS } from "@/core/channels";
import { HttpError, route } from "@/server/http";
import { listChannels } from "@/server/services/common";
import { adminDb, must } from "@/server/supabase";
import { setChannelCookie } from "./cookie";

const body = z.object({ name: z.string().trim().min(1).max(60), kind: z.enum(CHANNEL_KINDS) });
/** Creates a channel with the default settings and makes it the current one. */
export const POST = route({ body, rate: [20, 600] }, async ({ body, actor }) => {
  if (!BUILT_KINDS.includes(body.kind)) throw new HttpError(400, "This kind of channel is coming soon. Choose a kind that is available.");
  if ((await listChannels(actor.userId)).length >= MAX_CHANNELS) throw new HttpError(409, `You can have at most ${MAX_CHANNELS} channels`);
  const channel = must(await adminDb().from("channels").insert({ user_id: actor.userId, name: body.name, kind: body.kind }).select("*").single());
  await setChannelCookie(channel.id);
  return channel;
});
