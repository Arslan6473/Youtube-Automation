import "server-only";
import { isMissingColumn } from "@/core/setup";
import { isConfigured } from "./env";
import { adminDb } from "./supabase";

/** True when the per-channel AI keys upgrade has not been run. Any other database problem is left to the pages that need it. */
export async function needsAiKeysUpgrade(): Promise<boolean> {
  if (!isConfigured()) return false;
  try { return isMissingColumn((await adminDb().from("ai_providers").select("channel_id").limit(1)).error, "channel_id"); } catch { return false; }
}
