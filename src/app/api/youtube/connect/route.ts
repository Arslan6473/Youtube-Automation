import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { signState } from "@/server/crypto";
import { env } from "@/server/env";
import { currentUser, errorResponse } from "@/server/http";
import { currentChannel } from "@/server/services/common";
import { googleConfig } from "@/server/services/publishing";
import { consentUrl } from "@/server/youtube/oauth";

export async function GET(req: NextRequest) {
  try {
    const u = await currentUser(); if (!u) return NextResponse.redirect(`${env.appUrl()}/login`);
    const nonce = randomBytes(24).toString("base64url"), res = NextResponse.redirect(consentUrl(await googleConfig(await currentChannel(u.id)), signState(u.id, nonce, env.encryptionKey())));
    res.cookies.set("yt_oauth", nonce, { httpOnly: true, secure: env.appUrl().startsWith("https"), sameSite: "lax", maxAge: 600, path: "/api/youtube" }); return res;
  } catch (e) { return errorResponse(e, req); }
}
