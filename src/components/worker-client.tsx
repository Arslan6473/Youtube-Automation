"use client";
import { useEffect, useState } from "react";
import { api, setBearer } from "@/lib/api";
import { needsGemini, runPublish, runRenderJob } from "@/lib/run-render";
import { QUOTA_USED_UP } from "@/core/tts-languages";
/** `waiting` lists renders put back for the next run because the voice quota ran out: not errors, so `ok` ignores them. */
export type WorkerReport = { ok: boolean; rendered: number; published: number; errors: string[]; waiting: string[]; daily: unknown };
type DailyReport = { created: number; uploadsFinished: number; results: string[]; more: boolean; since: string };
declare global { interface Window { startWorker?: (secret: string, maxJobs: number) => Promise<WorkerReport> } }

export function WorkerClient() {
  const [line, setLine] = useState("Waiting for the render script");
  useEffect(() => {
    window.startWorker = async (secret, maxJobs) => {
      setBearer(secret); const out: WorkerReport = { ok: true, rendered: 0, published: 0, errors: [], waiting: [], daily: null }, say = (s: string) => { setLine(s); console.log(`[worker] ${s}`); };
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
      // Once a channel's Gemini quota runs out, the rest of the run skips that channel's Gemini-voiced jobs (each goes back
      // to the queue, behind the others, without a request) and keeps rendering the rest. Channels can have their own
      // keys, so the quota is tracked per channel. A job claimed a second time means only skipped jobs are left.
      const skipped = new Set<string>(), quotaOut = new Set<string>(); let current = "";
      for (let done = 0, tries = 0; done < maxJobs && tries < maxJobs + 50; tries++) {
        let last = "";
        try {
          const r = await runRenderJob({ requeue: (job) => { current = job.channelId; return skipped.has(job.jobId) || (quotaOut.has(job.channelId) && needsGemini(job)) ? QUOTA_USED_UP : null; }, onProgress: (p) => { const s = `${p.title}: ${p.stage} ${Math.floor(p.fraction * 10) * 10}%`; if (s !== last) say((last = s)); } }); if (!r) break;
          if (r.requeued) { if (skipped.has(r.jobId)) break; skipped.add(r.jobId); out.waiting.push(`Episode ${r.episodeId}: ${QUOTA_USED_UP}`); say(`Put episode ${r.episodeId} back for the next run: the voice quota is used up`); continue; }
          done++; out.rendered++; say(`Rendered episode ${r.episodeId}`);
          if (r.publishingJobId) { const p = await runPublish(r.publishingJobId); if (p.status === "published") { out.published++; say(`Published ${p.url}`); } else out.errors.push(p.error ?? "The upload did not finish"); }
        } catch (e) {
          if ((e as Error).name === "QuotaError") { if (current) quotaOut.add(current); const id = (e as { jobId?: string }).jobId; if (id) skipped.add(id); out.waiting.push((e as Error).message); say(`Waiting: ${(e as Error).message} Rendering the other channels.`); continue; } // the episode stays queued
          done++; out.errors.push((e as Error).message); say(`Failed: ${(e as Error).message}`);
        }
      }
      out.ok = out.errors.length === 0; return out;
    };
    return () => { delete window.startWorker; setBearer(null); };
  }, []);
  return <main className="p-8"><h1 className="text-xl font-bold">Renderer</h1><p className="mt-2 text-dim">{line}</p></main>;
}
