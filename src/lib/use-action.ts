"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

/** Runs one async action with busy, error and success state, then refreshes server data. */
export function useAction() {
  const router = useRouter(), [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [done, setDone] = useState<string | null>(null);
  const run = useCallback(async (key: string, fn: () => Promise<unknown>, success?: string) => {
    setBusy(key); setError(null); setDone(null);
    try { await fn(); if (success) setDone(success); router.refresh(); return true; } catch (e) { setError((e as Error).message); router.refresh(); return false; } finally { setBusy(null); }
  }, [router]);
  return { busy, error, done, run, setError };
}
