import { NextResponse, type NextRequest } from "next/server";
import { verifyState } from "@/server/crypto";
import { env } from "@/server/env";
import { currentUser } from "@/server/http";
import { putSecret } from "@/server/secrets";
import { getChannel, log } from "@/server/services/common";
import { dropLegacyToken, getAccount, googleConfig } from "@/server/services/publishing";
import { adminDb, must, ok } from "@/server/supabase";
import { myChannel, YoutubeError } from "@/server/youtube/api";
import { exchangeCode, GoogleAuthError } from "@/server/youtube/oauth";

export async function GET(req: NextRequest) {
  const back = (q: Record<string, string>) => { const r = NextResponse.redirect(`${env.appUrl()}/youtube?${new URLSearchParams(q)}`); r.cookies.set("yt_oauth", "", { path: "/api/youtube", maxAge: 0 }); return r; };
  try {
    const q = req.nextUrl.searchParams, u = await currentUser(); if (!u) return NextResponse.redirect(`${env.appUrl()}/login`);
    if (q.get("error")) return back({ error: q.get("error") === "access_denied" ? "You cancelled the Google sign-in" : "Google reported an error during sign-in" });
    const nonce = req.cookies.get("yt_oauth")?.value; const channelId = nonce && q.get("state") ? verifyState(q.get("state")!, u.id, nonce, env.encryptionKey()) : null; if (!channelId) return back({ error: "The sign-in link expired. Try connecting again." });
    const channel = await getChannel(u.id, channelId), t = await exchangeCode(await googleConfig(channel), q.get("code") ?? ""), ch = await myChannel({ accessToken: t.accessToken, base: env.googleApi() }), same = (await getAccount(channel.id))?.youtube_channel_id === ch.id;
    const taken = must(await adminDb().from("youtube_accounts").select("user_id, channel_id").eq("youtube_channel_id", ch.id).neq("channel_id", channel.id).limit(1))[0];
    if (taken) return back({ error: `This YouTube channel is already connected to ${taken.user_id === u.id ? (await getChannel(u.id, taken.channel_id).catch(() => null))?.name ?? "another channel" : "another account"}` });
    // Connecting a different channel starts again in private testing. The row is claimed before the token is saved,
    // so losing a race for the same YouTube channel never overwrites this channel's existing token.
    const saved = await adminDb().from("youtube_accounts").upsert({ user_id: u.id, channel_id: channel.id, youtube_channel_id: ch.id, channel_title: ch.title, thumbnail_url: ch.thumbnail, status: "connected", ...(same ? {} : { public_enabled: false, created_at: new Date().toISOString() }) }, { onConflict: "channel_id" });
    if (saved.error?.code === "23505") return back({ error: "This YouTube channel is already connected to another account" }); ok(saved);
    await putSecret(u.id, "youtube_refresh_token", t.refreshToken, channel.id);
    if (!same) ok(await adminDb().from("channels").update({ privacy: "private" }).eq("id", channel.id));
    await dropLegacyToken(channel); // the new token replaces any one saved before channels
    await log(u.id, null, null, "info", `Connected YouTube channel ${ch.title} to ${channel.name}`); return back({ connected: "1" });
  } catch (e) { if (!(e instanceof GoogleAuthError || e instanceof YoutubeError)) console.error("[youtube] callback", e); return back({ error: e instanceof GoogleAuthError || e instanceof YoutubeError ? e.message : "Connecting failed. Check the server log." }); }
}
