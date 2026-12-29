import { z } from "zod";
import { route } from "@/server/http";
import { getChannel } from "@/server/services/common";
import { setChannelCookie } from "../cookie";

export const POST = route({ body: z.object({ id: z.uuid() }) }, async ({ body, actor }) => {
  const channel = await getChannel(actor.userId, body.id); await setChannelCookie(channel.id);
  return { id: channel.id };
});
