import { NextResponse, type NextRequest } from "next/server";
import { verifyState } from "@/server/crypto";
import { env } from "@/server/env";
import { currentUser } from "@/server/http";
import { putSecret } from "@/server/secrets";
import { log } from "@/server/services/common";
import { getAccount, googleConfig } from "@/server/services/publishing";
import { adminDb, ok } from "@/server/supabase";
import { myChannel, YoutubeError } from "@/server/youtube/api";
import { exchangeCode, GoogleAuthError } from "@/server/youtube/oauth";

export async function GET(req: NextRequest) {
  const back = (q: Record<string, string>) => { const r = NextResponse.redirect(`${env.appUrl()}/youtube?${new URLSearchParams(q)}`); r.cookies.set("yt_oauth", "", { path: "/api/youtube", maxAge: 0 }); return r; };
  try {
    const q = req.nextUrl.searchParams, u = await currentUser(); if (!u) return NextResponse.redirect(`${env.appUrl()}/login`);
    if (q.get("error")) return back({ error: q.get("error") === "access_denied" ? "You cancelled the Google sign-in" : "Google reported an error during sign-in" });
    const nonce = req.cookies.get("yt_oauth")?.value; if (!nonce || !q.get("state") || !verifyState(q.get("state")!, u.id, nonce, env.encryptionKey())) return back({ error: "The sign-in link expired. Try connecting again." });
    const t = await exchangeCode(googleConfig(), q.get("code") ?? ""), ch = await myChannel({ accessToken: t.accessToken, base: env.googleApi() }), same = (await getAccount(u.id))?.channel_id === ch.id;
    await putSecret(u.id, "youtube_refresh_token", t.refreshToken);
    // Connecting a different channel starts again in private testing.
    ok(await adminDb().from("youtube_accounts").upsert({ user_id: u.id, channel_id: ch.id, channel_title: ch.title, thumbnail_url: ch.thumbnail, status: "connected", ...(same ? {} : { public_enabled: false, created_at: new Date().toISOString() }) }, { onConflict: "user_id" }));
    if (!same) ok(await adminDb().from("automation_settings").update({ privacy: "private" }).eq("user_id", u.id));
    await log(u.id, null, null, "info", `Connected YouTube channel ${ch.title}`); return back({ connected: "1" });
  } catch (e) { if (!(e instanceof GoogleAuthError || e instanceof YoutubeError)) console.error("[youtube] callback", e); return back({ error: e instanceof GoogleAuthError || e instanceof YoutubeError ? e.message : "Connecting failed. Check the server log." }); }
}
