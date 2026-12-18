import "server-only";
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
export async function runDaily(now = new Date(), budgetMs = 270_000) {
  const db = adminDb(), deadline = Date.now() + budgetMs, results: { user: string; result: string }[] = []; let created = 0;
  ok(await db.rpc("sweep_stale_jobs", {}));
  for (const s of must(await db.from("automation_settings").select("*").eq("enabled", true).order("last_run_at", { nullsFirst: true }))) {
    if (deadline - Date.now() < 60_000) break; // the next run continues with whoever waited longest
    let result: string;
    try {
      const slot = nextSlot(now, s.publish_time, s.timezone);
      let ep = await createEpisode(s.user_id, { category: s.category as Category | "mix", language: s.language, durationSec: s.duration_sec, characters: s.character_slugs, slot });
      if (!ep) { const prior = must(await db.from("episodes").select("*").eq("user_id", s.user_id).eq("slot_date", slot.date).single()); ep = prior.status === "pending" || (prior.status === "failed" && prior.failed_stage === "story") ? prior : null; }
      if (ep) { const done = await generateStory(s.user_id, ep.id, deadline - 30_000); created++; result = `Wrote "${done.title}" for ${slot.date}`; } else result = `${slot.date} is already in production`;
    } catch (e) { result = `Failed: ${(e as Error).message}`; }
    ok(await db.from("automation_settings").update({ last_run_at: new Date().toISOString(), last_run_result: result.slice(0, 400) }).eq("user_id", s.user_id));
    results.push({ user: s.user_id, result });
  }
  // Housekeeping must not hide a successful story, so each task fails on its own.
  const uploadsFinished = await resumeOpenUploads(deadline - 20_000).catch((e) => { console.error("[daily] uploads", e); return 0; });
  for (const s of must(await db.from("automation_settings").select("user_id, retention_days"))) {
    if (Date.now() > deadline) break;
    await applyRetention(s.user_id, s.retention_days).catch((e) => console.error("[daily] retention", e));
    if (await getAccount(s.user_id)) await reconcile(s.user_id).catch((e) => console.error("[daily] reconcile", (e as Error).message));
  }
  return { created, uploadsFinished, results: results.map((r) => r.result) };
}
