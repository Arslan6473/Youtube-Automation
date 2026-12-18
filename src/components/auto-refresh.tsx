"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
/** Re-reads server data while something is in progress. */
export function AutoRefresh({ active, seconds = 6 }: { active: boolean; seconds?: number }) { const r = useRouter(); useEffect(() => { if (!active) return; const id = setInterval(() => { if (!document.hidden) r.refresh(); }, seconds * 1000); return () => clearInterval(id); }, [active, seconds, r]); return null; }
