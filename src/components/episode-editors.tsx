"use client";
import { useState } from "react";
import type { VideoMetadata } from "@/core/metadata";
import { beatId, type Story } from "@/core/story";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { Button, Card, CardTitle, Field, Notice } from "./ui";

export function MetadataForm({ id, value, locked }: { id: string; value: VideoMetadata; locked: boolean }) {
  const [v, setV] = useState({ title: value.title, description: value.description, tags: value.tags.join(", "), hashtags: value.hashtags.join(" ") }), { busy, error, done, run } = useAction(), set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const save = () => run("save", () => api(`/api/episodes/${id}`, { metadata: { title: v.title, description: v.description, tags: v.tags.split(",").map((t) => t.trim()).filter(Boolean), hashtags: v.hashtags.split(/\s+/).filter(Boolean) } }, "PATCH"), "Saved");
  return <Card><CardTitle note={locked ? "Already sent. Edit these in YouTube Studio." : "Used for the YouTube upload"}>YouTube details</CardTitle><fieldset disabled={locked} className="space-y-4">
    <Field label="Title" hint={`${[...v.title].length} of 100 characters`}>{(i) => <input id={i} className="field" maxLength={100} value={v.title} onChange={set("title")} />}</Field><Field label="Description">{(i) => <textarea id={i} rows={3} maxLength={1200} className="field" value={v.description} onChange={set("description")} />}</Field>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Tags" hint="Separate with commas">{(i) => <input id={i} className="field" value={v.tags} onChange={set("tags")} />}</Field><Field label="Hashtags" hint="Separate with spaces">{(i) => <input id={i} className="field" value={v.hashtags} onChange={set("hashtags")} />}</Field></div>
    {error && <Notice tone="error">{error}</Notice>}{!locked && <div className="flex items-center gap-3"><Button busy={busy === "save"} onClick={save}>Save details</Button>{done && <span className="text-sm text-mint">{done}</span>}</div>}</fieldset></Card>;
}
export function ScriptEditor({ id, story, names, editable, hasVideo }: { id: string; story: Story; names: Record<string, string>; editable: boolean; hasVideo: boolean }) {
  const [edits, setEdits] = useState<Record<string, string>>({}), { busy, error, run } = useAction(), changed = Object.keys(edits).length;
  return <Card><CardTitle note={`Hook: ${story.hook}`}>Script</CardTitle><div className="space-y-6">{story.scenes.map((s, si) => <section key={si}><h3 className="text-sm font-bold">Scene {si + 1}: {s.graphic ? "motion graphics" : s.background.replaceAll("_", " ")}</h3><p className="mb-2 text-xs text-dim">{s.description}</p><ul className="space-y-1.5">{s.beats.map((b, bi) => { const k = beatId(si, bi), who = names[b.character] ?? b.character; return <li key={k} className="grid gap-x-3 gap-y-1 sm:grid-cols-[110px_1fr_auto] sm:items-center"><span className="truncate text-sm font-semibold">{who}</span>{b.text === null ? <span className="px-3 py-1.5 text-sm italic text-dim">{b.action === "idle" ? `looks ${b.expression}` : b.action}</span> : <input aria-label={`Line by ${who}`} className="field py-1.5" maxLength={160} disabled={!editable} value={edits[k] ?? b.text} onChange={(e) => { const n = { ...edits }; if (e.target.value === b.text) delete n[k]; else n[k] = e.target.value; setEdits(n); }} />}<span className="text-xs text-dim">{b.text ? b.expression : ""}{b.sfx && ` + ${b.sfx.replaceAll("_", " ")}`}</span></li>; })}</ul></section>)}</div>
    {error && <Notice tone="error" className="mt-4">{error}</Notice>}{changed > 0 && <div className="mt-5 flex flex-wrap items-center gap-3"><Button variant="primary" busy={busy === "save"} onClick={() => run("save", () => api(`/api/episodes/${id}`, { lines: edits }, "PATCH"))}>Save {changed} {changed === 1 ? "line" : "lines"}</Button><Button variant="ghost" onClick={() => setEdits({})}>Discard</Button>{hasVideo && <span className="text-sm text-dim">The video will need rendering again.</span>}</div>}</Card>;
}
