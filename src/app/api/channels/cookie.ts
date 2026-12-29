import { cookies } from "next/headers";
import { env } from "@/server/env";

/** Remembers the channel picked in the sidebar. Pages read it through currentChannel(). */
export async function setChannelCookie(id: string) {
  (await cookies()).set("channel", id, { httpOnly: true, sameSite: "lax", secure: env.isProduction(), path: "/", maxAge: 365 * 86400 });
}
