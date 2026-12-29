"use client";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { Button, Card, CardTitle, Field, Notice } from "./ui";

/** This channel's own Google OAuth keys. Without them the channel uses the app's shared keys. */
export function GoogleKeysCard({ channelId, clientId, own, shared, encryption, redirectUri }: { channelId: string; clientId: string | null; own: boolean; shared: boolean; encryption: boolean; redirectUri: string }) {
  const { busy, error, done, run } = useAction(), [id, setId] = useState(clientId ?? ""), [secret, setSecret] = useState(""), [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(redirectUri); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {} };
  const save = async (e: React.FormEvent) => { e.preventDefault(); if (await run("save", () => api(`/api/channels/${channelId}/google`, { clientId: id, clientSecret: secret }, "PUT"), "Keys saved. If this channel was connected, reconnect it.")) setSecret(""); };
  return <Card className="space-y-4"><CardTitle note={own ? "Using this channel's keys" : shared ? "Using shared keys" : "No keys yet: add this channel's keys to connect"}>Google API keys</CardTitle>
    <div><p className="mb-1.5 text-sm font-medium">Redirect URI</p><div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-ink px-3 py-2 text-xs">{redirectUri}</code><Button type="button" onClick={copy} aria-label="Copy redirect URI">{copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}{copied ? "Copied" : "Copy"}</Button></div><p className="mt-1.5 text-xs text-dim">Add this as an authorised redirect URI on the OAuth client in Google Cloud.</p></div>
    {!encryption ? <Notice>Set TOKEN_ENCRYPTION_KEY first. Keys are saved encrypted.</Notice> : <form onSubmit={save} className="space-y-3">
      <Field label="Client ID">{(fid) => <input id={fid} className="field" value={id} required autoComplete="off" placeholder="123…apps.googleusercontent.com" onChange={(e) => setId(e.target.value)} />}</Field>
      <Field label="Client secret" hint={own ? "Saved. Enter it again only to replace it." : undefined}>{(fid) => <input id={fid} type="password" className="field" value={secret} required autoComplete="off" onChange={(e) => setSecret(e.target.value)} />}</Field>
      {error && <Notice tone="error">{error}</Notice>}{done && <Notice tone="ok">{done}</Notice>}
      <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" busy={busy === "save"}>Save keys</Button>{own && <Button type="button" variant="ghost" busy={busy === "remove"} onClick={async () => { if (await run("remove", () => api(`/api/channels/${channelId}/google`, undefined, "DELETE"), "This channel now uses the shared keys")) setId(""); }}>Use shared keys</Button>}</div></form>}
  </Card>;
}
