import "server-only";
import { BUILT_KINDS } from "@/core/channels";
import { nextSlot } from "@/core/schedule";
import type { Category } from "@/core/vocab";
import { env } from "../env";
import { adminDb, must, ok } from "../supabase";
import { createEpisode, generateStory } from "./episodes";
import { applyRetention, getAccount, reconcile, resumeOpenUploads } from "./publishing";

/** Starts the GitHub Actions renderer now instead of waiting for its own schedule. */
export async function dispatchWorker(): Promise<{ ok: boolean; message: string }> {
  const gh = env.github(); if (!gh) return { ok: false, message: "GITHUB_REPO and GITHUB_DISPATCH_TOKEN are not set, so the renderer runs on its own schedule" };
  const res = await fetch(`https://api.github.com/repos/${gh.repo}/actions/workflows/render.yml/dispatches`, { method: "POST", headers: { authorization: `Bearer ${gh.token}`, accept: "application/vnd.github+json", "user-agent": "cartoon-factory" }, body: JSON.stringify({ ref: "main" }) }).catch(() => null);
  return res?.ok ? { ok: true, message: "Cloud renderer started" } : { ok: false, message: `GitHub did not start the renderer (${res?.status ?? "unreachable"})` };
}

/**
 * The daily job. It may run any number of times a day, from Vercel Cron and from the renderer: the unique slot
 * date means a day is only ever produced once, and a failed story is retried on the next run.
 */
export async function runDaily(now = new Date(), budgetMs = 270_000, since = new Date().toISOString()) {
  const db = adminDb(), deadline = Date.now() + budgetMs, results: string[] = []; let created = 0, more = false;
  ok(await db.rpc("sweep_stale_jobs", {}));
  // One story attempt per call keeps a call short; the caller repeats while `more` is true. Channels that waited longest go first.
  // `since` marks the start of the caller's run: a channel visited at or after it is done for this run, so repeated calls never revisit it.
  const sinceMs = Date.parse(since), built = (k: string) => (BUILT_KINDS as readonly string[]).includes(k);
  const channels = must(await db.from("channels").select("*").eq("enabled", true).order("last_run_at", { nullsFirst: true })).filter((c) => !c.last_run_at || Date.parse(c.last_run_at) < sinceMs);
  for (const [i, s] of channels.entries()) {
    if (deadline - Date.now() < 60_000) { more = channels.slice(i).some((c) => built(c.kind)); break; } // the next call continues with whoever waited longest
    let result: string, attempted = false;
    try {
      if (!built(s.kind)) result = `${s.name}: ${s.kind} videos are not available yet`;
      else {
        const slot = nextSlot(now, s.publish_time, s.timezone);
        let ep = await createEpisode(s.user_id, { channelId: s.id, category: s.category as Category | "mix", language: s.language, durationSec: s.duration_sec, characters: s.character_slugs, slot });
        if (!ep) { const prior = must(await db.from("episodes").select("*").eq("channel_id", s.id).eq("slot_date", slot.date).single()); ep = prior.status === "pending" || (prior.status === "failed" && prior.failed_stage === "story") ? prior : null; }
        if (ep) { attempted = true; const done = await generateStory(s.user_id, ep.id, deadline - 30_000); created++; result = `${s.name}: Wrote "${done.title}" for ${slot.date}`; } else result = `${s.name}: ${slot.date} is already in production`;
      }
    } catch (e) { attempted = true; result = `${s.name}: Failed: ${(e as Error).message}`; }
    ok(await db.from("channels").update({ last_run_at: new Date().toISOString(), last_run_result: result.slice(0, 400) }).eq("id", s.id));
    results.push(result);
    if (attempted) { more = channels.slice(i + 1).some((c) => built(c.kind)); break; }
  }
  if (more) return { created, uploadsFinished: 0, results, more, since };
  // Housekeeping must not hide a successful story, so each task fails on its own.
  const uploadsFinished = await resumeOpenUploads(deadline - 20_000).catch((e) => { console.error("[daily] uploads", e); return 0; });
  for (const s of must(await db.from("channels").select("*"))) {
    if (Date.now() > deadline) break;
    await applyRetention(s).catch((e) => console.error("[daily] retention", e));
    if (await getAccount(s.id)) await reconcile(s).catch((e) => console.error("[daily] reconcile", (e as Error).message));
  }
  return { created, uploadsFinished, results, more, since };
}
