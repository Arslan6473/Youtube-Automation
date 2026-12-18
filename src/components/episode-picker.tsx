"use client";
import { useRouter } from "next/navigation";
import { Select } from "./ui";
export function EpisodePicker({ path, value, episodes }: { path: string; value: string; episodes: { id: string; title: string | null }[] }) { const r = useRouter(); return <div className="mb-6 max-w-md"><Select label="Episode" value={value} onChange={(v) => r.push(`${path}?episode=${v}`)} options={episodes.map((e) => [e.id, e.title ?? "Untitled episode"] as const)} /></div>; }
