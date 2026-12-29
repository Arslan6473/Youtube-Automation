"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { Button, Notice, Toggle } from "./ui";
type Account = { title: string; thumbnail: string | null; status: "connected" | "reauth_required"; publicEnabled: boolean } | null;
export function YoutubeControls({ channelId, account, tested, configured, redirectUri }: { channelId: string; account: Account; tested: boolean; configured: boolean; redirectUri: string }) {
  const { busy, error, done, run } = useAction(), [confirming, setConfirming] = useState(false);
  // This route answers with a redirect to Google, which the client router cannot follow.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  const connect = () => { location.href = `/api/youtube/connect?channel=${channelId}`; };
  if (!configured) return <Notice>Set TOKEN_ENCRYPTION_KEY, and either save this channel&apos;s Google API keys below or set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET for shared keys. Register this redirect URI in Google Cloud:<code className="mt-2 block break-all text-fg">{redirectUri}</code></Notice>;
  if (!account) return <div className="space-y-3"><p className="text-sm text-dim">Connect once. The app asks for permission to upload videos and to read your channel name and video status.</p><Button variant="primary" className="w-full" onClick={connect}>Connect YouTube channel</Button></div>;
  return <div className="space-y-5"><div className="flex items-center gap-3">{account.thumbnail &&
      // eslint-disable-next-line @next/next/no-img-element -- remote avatar
      <img src={account.thumbnail} alt="" referrerPolicy="no-referrer" className="size-11 rounded-full" />}<div><p className="font-semibold">{account.title}</p><p className={`text-sm ${account.status === "connected" ? "text-mint" : "text-coral"}`}>{account.status === "connected" ? "Connected" : "Connection expired"}</p></div></div>
    {account.status !== "connected" && <Button variant="primary" className="w-full" onClick={connect}>Reconnect</Button>}
    <Toggle label="Public publishing" hint={tested || account.publicEnabled ? "Off: every upload is private. On: uploads use the privacy in Automation Settings." : "Unlocks after one private test upload succeeds."} checked={account.publicEnabled} disabled={busy !== null || (!tested && !account.publicEnabled)} onChange={(v) => void run("public", () => api("/api/youtube", { channelId, publicEnabled: v }, "PATCH"), v ? "New uploads will be public" : "New uploads will be private")} />
    {error && <Notice tone="error">{error}</Notice>}{done && <Notice tone="ok">{done}</Notice>}
    <div className="flex flex-wrap gap-2"><Button busy={busy === "sync"} onClick={() => run("sync", () => api("/api/youtube", { channelId }), "Checked with YouTube")}>Check video status</Button>{confirming ? <><Button variant="danger" busy={busy === "drop"} onClick={() => run("drop", () => api(`/api/youtube?channelId=${channelId}`, undefined, "DELETE"))}>Disconnect channel</Button><Button variant="ghost" onClick={() => setConfirming(false)}>Keep</Button></> : <Button variant="ghost" onClick={() => setConfirming(true)}>Disconnect</Button>}</div></div>;
}
