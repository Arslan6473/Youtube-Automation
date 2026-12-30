import type { Metadata } from "next";
import { CHANNEL_AI_KEYS_MIGRATION_MESSAGE, CHANNELS_MIGRATION_MESSAGE, isMissingTable } from "@/core/setup";
import { needsAiKeysUpgrade } from "@/server/setup-check";
import { featureStatus, isConfigured } from "@/server/env";
import { adminDb } from "@/server/supabase";
export const metadata: Metadata = { title: "Setup" };
export const dynamic = "force-dynamic";
/** True when the channels upgrade has not been run on the database. Any other database problem is left to the pages that need it. */
async function needsChannelsUpgrade() { if (!isConfigured()) return false; try { return isMissingTable((await adminDb().from("channels").select("id").limit(1)).error, "channels"); } catch { return false; } }
export default async function Setup() {
  const f = featureStatus(), [upgrade, aiKeys] = await Promise.all([needsChannelsUpgrade(), needsAiKeysUpgrade()]), rows: [string, boolean, string][] = [["Supabase database and sign-in", isConfigured(), "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY"], ["Secret encryption", f.encryption, "TOKEN_ENCRYPTION_KEY"], ["Owner allowlist", f.allowlist, "ALLOWED_EMAILS"], ["Google sign-in for YouTube", f.google, "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET"], ["Daily schedule", f.cron, "CRON_SECRET"], ["Cloud renderer", f.worker, "WORKER_SECRET"]];
  return <main className="mx-auto max-w-2xl px-5 py-16"><h1 className="text-3xl font-bold">Finish setting up</h1><p className="mt-2 text-dim">Add these environment variables in Vercel, or in <code>.env.local</code> when running locally, then restart. The README explains where each value comes from.</p>
    {upgrade && <div role="alert" className="mt-8 rounded-2xl border border-coral/40 bg-panel p-4"><p className="font-semibold text-coral">The database needs an upgrade</p><p className="mt-1 text-sm">{CHANNELS_MIGRATION_MESSAGE}, then reload this page. It turns your settings into your first channel and keeps your episodes and YouTube connection.</p></div>}
    {aiKeys && <div role="alert" className="mt-8 rounded-2xl border border-coral/40 bg-panel p-4"><p className="font-semibold text-coral">The database needs an upgrade</p><p className="mt-1 text-sm">{upgrade ? "After that, r" : "R"}{CHANNEL_AI_KEYS_MIGRATION_MESSAGE.slice(1)}, then reload this page. It lets each channel have its own AI keys; your saved keys stay shared by every channel.</p></div>}
    <ul className="mt-8 divide-y divide-line rounded-2xl border border-line bg-panel">{rows.map(([n, ok, v]) => <li key={n} className="flex items-start justify-between gap-4 p-4"><div><p className="font-semibold">{n}</p><p className="mt-1 break-words font-mono text-xs text-dim">{v}</p></div><span className={`text-sm font-semibold ${ok ? "text-mint" : "text-coral"}`}>{ok ? "Set" : "Missing"}</span></li>)}</ul></main>;
}
