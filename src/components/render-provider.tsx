"use client";
import { CircleCheck, CircleX, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { runPublish, runRenderJob, type RunProgress } from "@/lib/run-render";
import { Progress } from "./ui";

type Job = { kind: "render" | "publish"; episodeId: string; title: string; fraction: number; note: string; state: "running" | "done" | "failed" };
type Ctx = { job: Job | null; render: (episodeId: string, title: string) => void; publish: (jobId: string, episodeId: string, title: string) => void };
const C = createContext<Ctx | null>(null);
export const useRenderer = () => { const c = useContext(C); if (!c) throw new Error("RenderProvider is missing"); return c; };
const WEIGHT = { audio: [0, 0.3], render: [0.3, 0.6], validation: [0.95, 0.05], upload: [0.9, 0.05] } as const;

/** Lives in the layout so a render keeps going while you move between pages. */
export function RenderProvider({ children }: { children: ReactNode }) {
  const router = useRouter(), [job, setJob] = useState<Job | null>(null), running = useRef(false), stop = useRef<AbortController | null>(null);
  const start = useCallback(async (init: Pick<Job, "kind" | "episodeId" | "title">, fn: (set: (p: { fraction: number; note: string }) => void) => Promise<string>) => {
    if (running.current) return; running.current = true; setJob({ ...init, fraction: 0, note: "Starting", state: "running" });
    try { const note = await fn((p) => setJob((j) => j && { ...j, ...p })); setJob((j) => j && { ...j, state: "done", fraction: 1, note }); }
    catch (e) { setJob((j) => j && { ...j, state: "failed", note: (e as Error).message }); }
    finally { running.current = false; router.refresh(); }
  }, [router]);
  const render = useCallback((episodeId: string, title: string) => void start({ kind: "render", episodeId, title }, async (set) => {
    stop.current = new AbortController();
    const r = await runRenderJob({ episodeId, signal: stop.current.signal, onProgress: (p: RunProgress) => { const [a, w] = WEIGHT[p.stage]; set({ fraction: a + w * p.fraction, note: p.note }); } });
    if (!r) throw new Error("This episode is already being rendered somewhere else, or it is not waiting to render."); return "Video ready for your approval";
  }), [start]);
  const publish = useCallback((jobId: string, episodeId: string, title: string) => void start({ kind: "publish", episodeId, title }, async (set) => {
    const r = await runPublish(jobId, (s) => set({ fraction: s.total ? s.sent / s.total : 0.02, note: s.error ?? (s.total ? `Sent ${(s.sent / 1048576).toFixed(0)} of ${(s.total / 1048576).toFixed(0)} MB` : "Opening upload session") }));
    if (r.status === "failed") throw new Error(r.error ?? "The upload failed"); return r.status === "published" ? "Published to YouTube" : r.error ?? "Waiting to resume";
  }), [start]);
  useEffect(() => { if (job?.state !== "running") return; const warn = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", warn); return () => removeEventListener("beforeunload", warn); }, [job?.state]);

  return <C.Provider value={{ job, render, publish }}>{children}
    {job && <aside aria-live="polite" className="fixed inset-x-3 bottom-3 z-40 rounded-2xl border border-line bg-raised p-4 shadow-2xl shadow-black/50 sm:left-auto sm:right-5 sm:w-96">
      <div className="flex items-start gap-3">{job.state === "done" ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-mint" aria-hidden /> : job.state === "failed" ? <CircleX className="mt-0.5 size-5 shrink-0 text-coral" aria-hidden /> : null}
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{job.kind === "render" ? "Rendering" : "Uploading"}: {job.title}</p><p className={`mt-0.5 text-xs ${job.state === "failed" ? "text-coral" : "text-dim"}`}>{job.note}</p></div>
        {job.state === "running" ? job.kind === "render" && <button className="text-xs font-semibold text-dim hover:text-fg" onClick={() => stop.current?.abort()}>Cancel</button> : <button aria-label="Dismiss" className="text-dim hover:text-fg" onClick={() => setJob(null)}><X className="size-4" /></button>}</div>
      {job.state === "running" ? <div className="mt-3"><Progress value={job.fraction} label={job.note} /><p className="mt-2 text-xs text-dim">Keep this tab open. You can use other pages meanwhile.</p></div> : <Link href={`/episodes/${job.episodeId}`} className="mt-2 inline-block text-sm font-semibold text-sun hover:underline">Open episode</Link>}
    </aside>}
  </C.Provider>;
}
