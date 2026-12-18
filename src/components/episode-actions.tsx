"use client";
import { Check, Clapperboard, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { EpisodeStatus, Stage } from "@/core/status";
import { api } from "@/lib/api";
import { useAction } from "@/lib/use-action";
import { useRenderer } from "./render-provider";
import { Button, Notice } from "./ui";

type Props = { id: string; title: string; status: EpisodeStatus; failedStage: Stage | null; openUpload: string | null; canPublish: boolean; hasVideo: boolean; compact?: boolean };
/** Every action available for an episode in its current state. */
export function EpisodeActions({ id, title, status, failedStage, openUpload, canPublish, hasVideo, compact }: Props) {
  const router = useRouter(), { job, render, publish } = useRenderer(), { busy, error, run } = useAction(), [confirming, setConfirming] = useState(false), working = job?.state === "running";
  const act = (action: string) => run(action, async () => { const r = await api<{ publishingJobId?: string; next?: string }>(`/api/episodes/${id}/action`, { action }); if (r.publishingJobId) publish(r.publishingJobId, id, title); else if (r.next === "render" && !working) render(id, title); });
  return <div className="space-y-3"><div className="flex flex-wrap gap-2">
    {status === "ready_to_render" && <Button variant="primary" disabled={working} onClick={() => render(id, title)}><Clapperboard className="size-4" aria-hidden />Render video</Button>}
    {status === "awaiting_approval" && <><Button variant="primary" busy={busy === "approve"} disabled={working || !canPublish} title={canPublish ? undefined : "Connect YouTube first"} onClick={() => act("approve")}><Check className="size-4" aria-hidden />Approve and publish</Button><Button busy={busy === "reject"} onClick={() => act("reject")}><X className="size-4" aria-hidden />Reject</Button></>}
    {status === "uploading" && openUpload && <Button disabled={working} onClick={() => publish(openUpload, id, title)}><Upload className="size-4" aria-hidden />Continue upload</Button>}
    {(status === "failed" || status === "pending") && <Button variant="primary" busy={busy === "retry"} disabled={working} onClick={() => act("retry")}><RefreshCw className="size-4" aria-hidden />{failedStage === "upload" ? "Retry upload" : failedStage === "story" || failedStage === "scenes" || status === "pending" ? "Write it again" : "Retry render"}</Button>}
    {!compact && hasVideo && ["awaiting_approval", "rejected", "failed"].includes(status) && <Button busy={busy === "rerender"} disabled={working} onClick={() => act("rerender")}><RefreshCw className="size-4" aria-hidden />Render again</Button>}
    {!compact && !["uploading", "generating", "rendering"].includes(status) && (confirming ? <><Button variant="danger" busy={busy === "delete"} onClick={() => run("delete", async () => { await api(`/api/episodes/${id}`, undefined, "DELETE"); router.push("/episodes"); })}>Delete permanently</Button><Button variant="ghost" onClick={() => setConfirming(false)}>Keep</Button></> : <Button variant="ghost" onClick={() => setConfirming(true)}><Trash2 className="size-4" aria-hidden />Delete</Button>)}
  </div>{error && <Notice tone="error">{error}</Notice>}{status === "awaiting_approval" && !canPublish && !compact && <Notice>Connect your YouTube channel to publish this video. You can download it meanwhile.</Notice>}</div>;
}
