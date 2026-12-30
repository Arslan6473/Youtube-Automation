"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CHANNEL_KINDS, CHANNEL_KIND_LABELS, isBuilt, type ChannelKind } from "@/core/channels";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { Button, Card, CardTitle, Field, Notice } from "./ui";

/** Rename the current channel, change its kind, or delete it. */
export function ChannelCard({ id, name, kind, only }: { id: string; name: string; kind: ChannelKind; only: boolean }) {
  const router = useRouter(), { busy, error, done, run } = useAction(), [value, setValue] = useState(name), [newKind, setKind] = useState(kind), [confirming, setConfirming] = useState(false);
  return <Card className="space-y-4"><CardTitle note={`Kind: ${CHANNEL_KIND_LABELS[kind]}`}>Channel</CardTitle>
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run("rename", () => api(`/api/channels/${id}`, { name: value }, "PATCH"), "Channel renamed"); }}>
      <div className="min-w-48 flex-1"><Field label="Channel name">{(fid) => <input id={fid} className="field" value={value} maxLength={60} required onChange={(e) => setValue(e.target.value)} />}</Field></div>
      <Button type="submit" busy={busy === "rename"} disabled={!value.trim() || value.trim() === name}>Rename</Button></form>
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run("kind", () => api(`/api/channels/${id}`, { kind: newKind }, "PATCH"), "Kind changed"); }}>
      <div className="min-w-48 flex-1"><Field label="Kind" hint={isBuilt(newKind) ? "Makes a new episode every day when automation is on." : "Not built yet: this channel makes no daily videos until this format is ready."}>{(fid) => <select id={fid} className="field" value={newKind} onChange={(e) => setKind(e.target.value as ChannelKind)}>{CHANNEL_KINDS.map((k) => <option key={k} value={k}>{CHANNEL_KIND_LABELS[k]}{isBuilt(k) ? "" : " (not built yet)"}</option>)}</select>}</Field></div>
      <Button type="submit" busy={busy === "kind"} disabled={newKind === kind}>Change kind</Button></form>
    {error && <Notice tone="error">{error}</Notice>}{done && <Notice tone="ok">{done}</Notice>}
    <div className="border-t border-line pt-4">{only ? <p className="text-sm text-dim">This is your only channel, so it cannot be deleted.</p> : confirming
      ? <div className="space-y-3"><p className="text-sm">Delete “{name}”? Its YouTube connection and Google keys are removed. A channel that still has episodes cannot be deleted.</p><div className="flex gap-2"><Button variant="danger" busy={busy === "delete"} onClick={() => run("delete", async () => { await api(`/api/channels/${id}`, undefined, "DELETE"); router.push("/dashboard"); })}>Yes, delete channel</Button><Button variant="ghost" onClick={() => setConfirming(false)}>Keep</Button></div></div>
      : <Button variant="danger" onClick={() => setConfirming(true)}>Delete channel</Button>}</div></Card>;
}
