"use client";
import { useEffect, useState } from "react";
import { api, setBearer } from "@/lib/api";
import { runPublish, runRenderJob } from "@/lib/run-render";
export type WorkerReport = { ok: boolean; rendered: number; published: number; errors: string[]; daily: unknown };
type DailyReport = { created: number; uploadsFinished: number; results: string[]; more: boolean; since: string };
declare global { interface Window { startWorker?: (secret: string, maxJobs: number) => Promise<WorkerReport> } }

export function WorkerClient() {
  const [line, setLine] = useState("Waiting for the render script");
  useEffect(() => {
    window.startWorker = async (secret, maxJobs) => {
      setBearer(secret); const out: WorkerReport = { ok: true, rendered: 0, published: 0, errors: [], daily: null }, say = (s: string) => { setLine(s); console.log(`[worker] ${s}`); };
      const caps = await (await import("@/engine/export/encode")).detectCapabilities(); say(caps.detail);
      // The check-in records encoder health and creates today's episode if the Vercel cron has not.
      // Each call writes at most one channel's story; keep calling while more channels wait (never more than 8 calls).
      let since: string | undefined, daily: DailyReport = { created: 0, uploadsFinished: 0, results: [], more: false, since: "" };
      try {
        for (let call = 0; call < 8; call++) {
          const d = await api<DailyReport>("/api/worker", { healthy: caps.path !== null, detail: caps.detail, since }); daily = { created: daily.created + d.created, uploadsFinished: daily.uploadsFinished + d.uploadsFinished, results: [...daily.results, ...d.results], more: d.more, since: d.since }; since = d.since; out.daily = daily;
          say(`Daily run ${call + 1}: ${d.results.join(" | ") || "nothing to do"}${d.more ? " (more channels waiting)" : ""}`); if (!d.more) break;
        }
      } catch (e) { out.errors.push((e as Error).message); say(`Daily run failed: ${(e as Error).message}`); }
      if (!caps.path) return { ...out, ok: false, errors: [...out.errors, caps.detail] };
      for (let i = 0; i < maxJobs; i++) {
        let last = "";
        try {
          const r = await runRenderJob({ onProgress: (p) => { const s = `${p.title}: ${p.stage} ${Math.floor(p.fraction * 10) * 10}%`; if (s !== last) say((last = s)); } }); if (!r) break; out.rendered++; say(`Rendered episode ${r.episodeId}`);
          if (r.publishingJobId) { const p = await runPublish(r.publishingJobId); if (p.status === "published") { out.published++; say(`Published ${p.url}`); } else out.errors.push(p.error ?? "The upload did not finish"); }
        } catch (e) {
          out.errors.push((e as Error).message); say(`Failed: ${(e as Error).message}`);
          if ((e as Error).name === "QuotaError") { say("Stopping: the voice quota is used up until the next run"); break; } // the episode stays queued
        }
      }
      out.ok = out.errors.length === 0; return out;
    };
    return () => { delete window.startWorker; setBearer(null); };
  }, []);
  return <main className="p-8"><h1 className="text-xl font-bold">Renderer</h1><p className="mt-2 text-dim">{line}</p></main>;
}
