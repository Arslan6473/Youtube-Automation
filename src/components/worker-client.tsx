"use client";
import { useEffect, useState } from "react";
import { api, setBearer } from "@/lib/api";
import { runPublish, runRenderJob } from "@/lib/run-render";
export type WorkerReport = { ok: boolean; rendered: number; published: number; errors: string[]; daily: unknown };
declare global { interface Window { startWorker?: (secret: string, maxJobs: number) => Promise<WorkerReport> } }

export function WorkerClient() {
  const [line, setLine] = useState("Waiting for the render script");
  useEffect(() => {
    window.startWorker = async (secret, maxJobs) => {
      setBearer(secret); const out: WorkerReport = { ok: true, rendered: 0, published: 0, errors: [], daily: null }, say = (s: string) => { setLine(s); console.log(`[worker] ${s}`); };
      const caps = await (await import("@/engine/export/encode")).detectCapabilities(); say(caps.detail);
      // The check-in records encoder health and creates today's episode if the Vercel cron has not.
      out.daily = await api("/api/worker", { healthy: caps.path !== null, detail: caps.detail }); say(`Daily run: ${JSON.stringify(out.daily)}`); if (!caps.path) return { ...out, ok: false, errors: [caps.detail] };
      for (let i = 0; i < maxJobs; i++) {
        let last = "";
        try {
          const r = await runRenderJob({ onProgress: (p) => { const s = `${p.title}: ${p.stage} ${Math.floor(p.fraction * 10) * 10}%`; if (s !== last) say((last = s)); } }); if (!r) break; out.rendered++; say(`Rendered episode ${r.episodeId}`);
          if (r.publishingJobId) { const p = await runPublish(r.publishingJobId); if (p.status === "published") { out.published++; say(`Published ${p.url}`); } else out.errors.push(p.error ?? "The upload did not finish"); }
        } catch (e) { out.errors.push((e as Error).message); say(`Failed: ${(e as Error).message}`); }
      }
      out.ok = out.errors.length === 0; return out;
    };
    return () => { delete window.startWorker; setBearer(null); };
  }, []);
  return <main className="p-8"><h1 className="text-xl font-bold">Renderer</h1><p className="mt-2 text-dim">{line}</p></main>;
}
