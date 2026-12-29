import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { signState } from "@/server/crypto";
import { env } from "@/server/env";
import { currentUser, errorResponse, HttpError, uuid } from "@/server/http";
import { getChannel } from "@/server/services/common";
import { googleConfig, uploadRunning } from "@/server/services/publishing";
import { consentUrl } from "@/server/youtube/oauth";

export async function GET(req: NextRequest) {
  try {
    const u = await currentUser(); if (!u) return NextResponse.redirect(`${env.appUrl()}/login`);
    const id = uuid.safeParse(req.nextUrl.searchParams.get("channel")); if (!id.success) throw new HttpError(400, "channel: pick a channel to connect");
    const channel = await getChannel(u.id, id.data); // The browser navigated here, so the refusal goes back to the YouTube page rather than as a JSON error.
    if (await uploadRunning(channel.id)) return NextResponse.redirect(`${env.appUrl()}/youtube?${new URLSearchParams({ error: "An upload is running on this channel. Wait for it to finish before connecting YouTube again." })}`);
    const nonce = randomBytes(24).toString("base64url"), res = NextResponse.redirect(consentUrl(await googleConfig(channel), signState(u.id, channel.id, nonce, env.encryptionKey())));
    res.cookies.set("yt_oauth", nonce, { httpOnly: true, secure: env.appUrl().startsWith("https"), sameSite: "lax", maxAge: 600, path: "/api/youtube" }); return res;
  } catch (e) { return errorResponse(e, req); }
}
