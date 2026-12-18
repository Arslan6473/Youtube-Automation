import type { Metadata } from "next";
import { featureStatus, isConfigured } from "@/server/env";
export const metadata: Metadata = { title: "Setup" };
export const dynamic = "force-dynamic";
export default function Setup() {
  const f = featureStatus(), rows: [string, boolean, string][] = [["Supabase database and sign-in", isConfigured(), "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY"], ["Secret encryption", f.encryption, "TOKEN_ENCRYPTION_KEY"], ["Owner allowlist", f.allowlist, "ALLOWED_EMAILS"], ["Google sign-in for YouTube", f.google, "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET"], ["Daily schedule", f.cron, "CRON_SECRET"], ["Cloud renderer", f.worker, "WORKER_SECRET"]];
  return <main className="mx-auto max-w-2xl px-5 py-16"><h1 className="text-3xl font-bold">Finish setting up</h1><p className="mt-2 text-dim">Add these environment variables in Vercel, or in <code>.env.local</code> when running locally, then restart. The README explains where each value comes from.</p>
    <ul className="mt-8 divide-y divide-line rounded-2xl border border-line bg-panel">{rows.map(([n, ok, v]) => <li key={n} className="flex items-start justify-between gap-4 p-4"><div><p className="font-semibold">{n}</p><p className="mt-1 break-words font-mono text-xs text-dim">{v}</p></div><span className={`text-sm font-semibold ${ok ? "text-mint" : "text-coral"}`}>{ok ? "Set" : "Missing"}</span></li>)}</ul></main>;
}
