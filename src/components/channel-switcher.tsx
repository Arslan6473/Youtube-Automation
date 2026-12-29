"use client";
import { Plus } from "lucide-react";
import { useState } from "react";
import { BUILT_KINDS, CHANNEL_KINDS, CHANNEL_KIND_LABELS, MAX_CHANNELS, type ChannelKind } from "@/core/channels";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { Button, Notice } from "./ui";

export type ChannelOption = { id: string; name: string; kind: ChannelKind };
/** Picks the channel every page shows, and adds a new one. The choice is saved in a cookie by the server. */
export function ChannelSwitcher({ channels, currentId, onDone }: { channels: ChannelOption[]; currentId: string; onDone?: () => void }) {
  const { busy, error, run } = useAction(), [adding, setAdding] = useState(false), [name, setName] = useState(""), [kind, setKind] = useState<ChannelKind>("comedy");
  // run() refreshes the page, so server components read the new cookie.
  const pick = async (id: string) => { if (await run("switch", () => api("/api/channels/current", { id }))) onDone?.(); };
  const create = async (e: React.FormEvent) => { e.preventDefault(); if (await run("create", () => api("/api/channels", { name, kind }))) { setAdding(false); setName(""); onDone?.(); } };
  return <div className="space-y-2">
    <label className="block"><span className="sr-only">Channel</span><select className="field" value={currentId} disabled={busy !== null} onChange={(e) => void pick(e.target.value)}>{channels.map((c) => <option key={c.id} value={c.id}>{c.name} · {CHANNEL_KIND_LABELS[c.kind]}</option>)}</select></label>
    {adding ? <form onSubmit={create} className="space-y-2 rounded-xl border border-line bg-ink p-3">
      <label className="block text-xs font-medium">Channel name<input className="field mt-1" value={name} maxLength={60} required autoFocus onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-xs font-medium">Kind<select className="field mt-1" value={kind} onChange={(e) => setKind(e.target.value as ChannelKind)}>{CHANNEL_KINDS.map((k) => <option key={k} value={k} disabled={!BUILT_KINDS.includes(k)}>{CHANNEL_KIND_LABELS[k]}{BUILT_KINDS.includes(k) ? "" : " (coming soon)"}</option>)}</select></label>
      <div className="flex gap-2"><Button type="submit" variant="primary" busy={busy === "create"} disabled={!name.trim()}>Create</Button><Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button></div>
    </form> : channels.length < MAX_CHANNELS && <button type="button" className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-dim hover:bg-raised hover:text-fg" onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden />Add channel</button>}
    {error && <Notice tone="error">{error}</Notice>}
  </div>;
}
