import type { Metadata } from "next";
import { BrowserCheck } from "@/components/browser-check";
import { Card, CardTitle, PageTitle } from "@/components/ui";
import { featureStatus } from "@/server/env";
import { requirePage } from "@/server/page";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Application Settings" };
export default async function Page() {
  const { db, user } = await requirePage(), f = featureStatus(), assets = must(await db.from("generated_assets").select("size_bytes").is("deleted_at", null)), used = assets.reduce((a, x) => a + x.size_bytes, 0) / 1048576;
  const rows: [string, boolean, string][] = [["Secret encryption", f.encryption, "TOKEN_ENCRYPTION_KEY"], ["YouTube sign-in", f.google, "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET"], ["Daily schedule", f.cron, "CRON_SECRET"], ["Cloud renderer access", f.worker, "WORKER_SECRET"], ["Start renderer from the dashboard", f.dispatch, "GITHUB_REPO and GITHUB_DISPATCH_TOKEN"], ["Owner-only access", f.allowlist, "ALLOWED_EMAILS"]];
  return <><PageTitle title="Application settings" /><div className="grid gap-6 lg:grid-cols-2"><Card><CardTitle note="Set these in Vercel, then redeploy">Server configuration</CardTitle><ul className="space-y-3 text-sm">{rows.map(([n, ok, v]) => <li key={n} className="flex items-start justify-between gap-4"><div><p>{n}</p><p className="font-mono text-xs text-dim">{v}</p></div><span className={ok ? "text-mint" : "text-coral"}>{ok ? "Set" : "Missing"}</span></li>)}</ul>{!f.allowlist && <p className="mt-4 text-sm text-coral">Anyone who finds this address can create an account. Set ALLOWED_EMAILS to your own email address.</p>}</Card>
    <div className="space-y-6"><Card><CardTitle note="What this browser can do when rendering">This browser</CardTitle><BrowserCheck /></Card><Card><CardTitle>Storage</CardTitle><p className="font-display text-3xl font-bold tabular-nums">{used.toFixed(0)} <span className="text-base font-normal text-dim">of 1,024 MB on the free plan</span></p><p className="mt-2 text-sm text-dim">Published videos are removed after the number of days in Automation Settings.</p></Card><Card><CardTitle>Account</CardTitle><p className="text-sm text-dim">Signed in as {user.email}</p></Card></div></div></>;
}
