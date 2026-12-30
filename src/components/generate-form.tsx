"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Appearance } from "@/core/characters";
import { CATEGORIES, CATEGORY_LABELS, isTechTopic, LANGUAGE_LABELS, LANGUAGES, TECH_TOPIC_LABELS, TECH_TOPICS, type Language } from "@/core/vocab";
import { api } from "@/lib/api";
import { CharacterSvg } from "./character-svg";
import { useRenderer } from "./render-provider";
import { Button, Card, CardTitle, Field, Notice, Select, Slider, Toggle } from "./ui";
import { cx } from "@/lib/cx";

type Cast = { slug: string; name: string; personality: string; appearance: Appearance }[];
export const CATEGORY_OPTIONS = [["mix", "Surprise me (rotates)"], ...CATEGORIES.map((c) => [c, CATEGORY_LABELS[c]] as const)] as const;
export const TOPIC_OPTIONS = [["mix", "Surprise me (rotates)"], ...TECH_TOPICS.map((t) => [t, TECH_TOPIC_LABELS[t]] as const)] as const;
/** The category a form starts on: the saved one when it belongs to the channel's format, else "mix" (a channel whose kind changed keeps its old value). */
export const startCategory = (tech: boolean, c: string) => (c === "mix" || (tech ? isTechTopic(c) : (CATEGORIES as readonly string[]).includes(c)) ? c : "mix");
export const LANGUAGE_OPTIONS = LANGUAGES.map((l) => [l, LANGUAGE_LABELS[l]] as const);

export function CastPicker({ cast, value, onChange }: { cast: Cast; value: string[]; onChange: (v: string[]) => void }) {
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{cast.map((c) => { const on = value.includes(c.slug); return <button type="button" key={c.slug} aria-pressed={on} title={c.personality} onClick={() => onChange(on ? value.filter((x) => x !== c.slug) : [...value, c.slug])} className={cx("rounded-xl border p-2 text-center transition-colors", on ? "border-sun bg-sun/10" : "border-line bg-ink hover:border-dim/60")}><CharacterSvg appearance={c.appearance} expression={on ? "happy" : "neutral"} label={c.name} className="mx-auto h-28" /><span className="mt-1 block text-sm font-semibold">{c.name}</span></button>; })}</div>;
}
export function GenerateForm({ channelId, tech, cast, defaults }: { channelId: string; tech: boolean; cast: Cast; defaults: { category: string; language: Language; duration_sec: number } }) {
  const router = useRouter(), { job, render } = useRenderer(), [category, setCategory] = useState(startCategory(tech, defaults.category)), [language, setLanguage] = useState(defaults.language), [durationSec, setDuration] = useState(defaults.duration_sec), [characters, setCharacters] = useState<string[]>([]), [premise, setPremise] = useState(""), [auto, setAuto] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const tooFew = !tech && characters.length === 1;
  const go = async () => { setBusy(true); setError(null); try { const { id } = await api<{ id: string }>("/api/episodes/generate", { channelId, category, language, durationSec, characters: tech ? [] : characters, premise: premise || null }); if (auto && job?.state !== "running") render(id, "New episode"); router.push(`/episodes/${id}`); router.refresh(); } catch (e) { setError((e as Error).message); setBusy(false); } };
  const form = <Card className="space-y-5 self-start">
    {tech ? <Select label="Topic" value={category} onChange={setCategory} options={TOPIC_OPTIONS} /> : <Select label="Comedy category" value={category} onChange={setCategory} options={CATEGORY_OPTIONS} />}<Select label="Language" value={language} onChange={setLanguage} options={LANGUAGE_OPTIONS} /><Slider label="Target length" min={30} max={60} step={5} value={durationSec} onChange={setDuration} format={(v) => `${v} seconds`} />
    <Field label={tech ? "Idea (optional)" : "Premise (optional)"} hint="Leave empty and the writer invents one.">{(id) => <textarea id={id} rows={3} maxLength={400} className="field" value={premise} onChange={(e) => setPremise(e.target.value)} placeholder={tech ? "Why does a phone get warm while charging?" : "Uncle Rafiq tries to return a watermelon because it was too round"} />}</Field>
    <Toggle label="Render when the script is ready" hint="Rendering happens in this tab and takes a few minutes." checked={auto} onChange={setAuto} />
    {error && <Notice tone="error">{error}</Notice>}<Button variant="primary" className="w-full" busy={busy} disabled={tooFew} onClick={go}>{busy ? "Writing the script" : "Generate episode"}</Button>{tooFew && <p className="text-xs text-dim">Comedy needs a second character. Pick one more, or clear your choice.</p>}</Card>;
  if (tech) return <div className="max-w-xl">{form}</div>;
  return <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">{form}
    <Card><CardTitle note={characters.length ? `${characters.length} chosen. The writer uses 2 or 3 of them.` : "No choice made, so the writer casts from everyone."}>Cast</CardTitle><CastPicker cast={cast} value={characters} onChange={setCharacters} /></Card></div>;
}
