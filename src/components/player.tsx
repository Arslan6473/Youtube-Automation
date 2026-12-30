"use client";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CastMember } from "@/core/characters";
import type { Story } from "@/core/story";
import { buildTimeline, type Timeline } from "@/core/timeline";
import { mixAudio, type MixLevels } from "@/engine/audio/mix";
import type { TtsProviderId } from "@/engine/audio/tts/types";
import { envelopesFor, pcmFor, prepareVoices } from "@/engine/pipeline";
import { loadFonts, needsRtlFont, renderFrame, type RenderInput } from "@/engine/renderer";
import { Button, Notice } from "./ui";
import { cx } from "@/lib/cx";

export type PlayerProps = { story: Story; cast: CastMember[]; channelId: string; title: string; seed: number; provider: TtsProviderId; levels: MixLevels; subtitles: boolean; saved: Record<string, string>; recorded?: string[] };
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const LANES = ["bg-sun", "bg-sky", "bg-mint", "bg-coral"];

/** Live preview using the same renderFrame and mixer as the export. Silent with estimated timing until voices are loaded. */
export function Player({ story, cast, channelId, title, seed, provider, levels, subtitles, saved, recorded }: PlayerProps) {
  const draft = useMemo(() => buildTimeline(story), [story]);
  const canvas = useRef<HTMLCanvasElement>(null), audio = useRef<{ ctx: AudioContext; buf: AudioBuffer } | null>(null), src = useRef<AudioBufferSourceNode | null>(null), clock = useRef({ at: 0, from: 0 });
  const [voiced, setVoiced] = useState<{ tl: Timeline; env: RenderInput["envelopes"] } | null>(null), [t, setT] = useState(0), [playing, setPlaying] = useState(false), [note, setNote] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [captions, setCaptions] = useState(subtitles);
  const tl = voiced?.tl ?? draft, input = useMemo<RenderInput>(() => ({ timeline: tl, cast, title, envelopes: voiced?.env, subtitles: captions }), [tl, cast, title, voiced, captions]);

  useEffect(() => { let live = true; loadFonts("", needsRtlFont(input)).catch(() => {}).then(() => { const c = canvas.current?.getContext("2d"); if (live && c) renderFrame(c, input, Math.min(t, tl.duration - 0.01)); }); return () => { live = false; }; }, [input, t, tl.duration]);
  const halt = useCallback(() => { src.current?.stop(); src.current = null; setPlaying(false); }, []);
  useEffect(() => () => { src.current?.stop(); void audio.current?.ctx.close(); }, []);
  useEffect(() => {
    if (!playing) return; let id = 0;
    const tick = () => { const ctx = audio.current?.ctx, now = (ctx ? ctx.currentTime : performance.now() / 1000) - clock.current.at + clock.current.from; if (now >= tl.duration) { halt(); setT(tl.duration - 0.01); return; } setT(Math.max(0, now)); id = requestAnimationFrame(tick); };
    id = requestAnimationFrame(tick); return () => cancelAnimationFrame(id);
  }, [playing, tl.duration, halt]);

  const play = async (from = t >= tl.duration - 0.05 ? 0 : t) => {
    src.current?.stop(); const a = audio.current; if (a) { await a.ctx.resume(); const s = a.ctx.createBufferSource(); s.buffer = a.buf; s.connect(a.ctx.destination); s.start(0, from); src.current = s; }
    clock.current = { at: a ? a.ctx.currentTime : performance.now() / 1000, from }; setPlaying(true);
  };
  const seek = (v: number) => { setT(v); if (playing) void play(v); };
  const addVoices = async () => {
    halt(); setError(null); setNote("Preparing voices");
    try {
      const { voices, timeline } = await prepareVoices({ story, cast, channelId, provider, saved, recorded, onProgress: (p) => setNote(p.note) }); setNote("Mixing");
      const buf = await mixAudio(timeline, pcmFor(voices), seed, levels); audio.current ??= { ctx: new AudioContext(), buf }; audio.current.buf = buf; setVoiced({ tl: timeline, env: envelopesFor(voices) }); setT(0);
    } catch (e) { setError((e as Error).message); } finally { setNote(null); }
  };
  const pct = (v: number) => `${(v / tl.duration) * 100}%`;

  return <div className="grid gap-6 lg:grid-cols-[minmax(240px,340px)_1fr]">
    <div><canvas ref={canvas} width={540} height={960} aria-label={`Preview of ${title}`} className="aspect-[9/16] w-full rounded-2xl border border-line bg-black" /></div>
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => (playing ? halt() : void play())}>{playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}{playing ? "Pause" : "Play"}</Button>
        <Button onClick={() => { setT(0); if (playing) void play(0); }}><RotateCcw className="size-4" aria-hidden />Restart</Button>
        <Button busy={note !== null} onClick={addVoices}>{voiced ? "Refresh voices" : "Add voices and music"}</Button>
        <label className="ml-1 flex items-center gap-2 text-sm text-dim"><input type="checkbox" className="accent-sun" checked={captions} onChange={(e) => setCaptions(e.target.checked)} />Subtitles</label>
        <span className="ml-auto text-sm tabular-nums text-dim">{fmt(t)} / {fmt(tl.duration)}</span>
      </div>
      {note && <Notice>{note}</Notice>}{error && <Notice tone="error">{error}</Notice>}
      {!voiced && !note && <p className="text-sm text-dim">Silent draft with estimated timing. Add voices to hear it and see exact lip sync.</p>}
      {tl.fit !== "ok" && <Notice tone="error">This version runs {tl.duration.toFixed(1)}s. A video must be 30 to 60 seconds.</Notice>}
      <div className="rounded-2xl border border-line bg-panel p-4">
        <input type="range" aria-label="Position in video" className="w-full" min={0} max={tl.duration} step={1 / 30} value={t} onChange={(e) => seek(Number(e.target.value))} />
        <div className="relative mt-3 space-y-1.5 overflow-hidden">
          <Lane name="Scenes">{tl.scenes.map((s) => <button key={s.index} onClick={() => seek(s.start)} className="absolute inset-y-0 overflow-hidden rounded bg-line px-1.5 text-left text-[11px] hover:bg-dim/40" style={{ left: pct(s.start), width: `calc(${pct(s.end - s.start)} - 2px)` }}>{s.background.replaceAll("_", " ")}</button>)}</Lane>
          {story.characters.map((c, i) => <Lane key={c} name={cast.find((m) => m.slug === c)?.name ?? c}>{tl.dialogue.filter((d) => d.character === c).map((d) => <button key={d.id} title={d.text} onClick={() => seek(d.start)} className={cx("absolute inset-y-1 rounded", LANES[i % 4], t >= d.start && t < d.end ? "opacity-100" : "opacity-55 hover:opacity-80")} style={{ left: pct(d.start), width: pct(d.end - d.start) }}><span className="sr-only">{d.text}</span></button>)}</Lane>)}
          <Lane name="Effects">{tl.sfx.map((s, i) => <span key={i} title={s.id.replaceAll("_", " ")} className="absolute top-1/2 size-2.5 -translate-y-1/2 rotate-45 bg-fg" style={{ left: pct(s.at) }} />)}</Lane>
          <div className="pointer-events-none absolute inset-y-0 left-[76px] right-0"><div className="absolute inset-y-0 w-0.5 bg-fg" style={{ left: pct(t) }} /></div>
        </div>
      </div>
      <ol className="space-y-1 text-sm">{tl.dialogue.map((d) => <li key={d.id}><button onClick={() => seek(d.start)} className={cx("w-full rounded-lg px-3 py-1.5 text-left", t >= d.start && t < d.end ? "bg-raised text-fg" : "text-dim hover:text-fg")}><span className="mr-2 font-semibold">{cast.find((c) => c.slug === d.character)?.name}</span>{d.text}</button></li>)}</ol>
    </div></div>;
}
const Lane = ({ name, children }: { name: string; children: React.ReactNode }) => <div className="flex h-6 items-center"><span className="w-[76px] shrink-0 truncate pr-2 text-[11px] text-dim">{name}</span><div className="relative h-full flex-1 rounded bg-ink">{children}</div></div>;
