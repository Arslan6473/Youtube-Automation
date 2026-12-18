"use client";
import { useEffect, useState } from "react";
import type { Capabilities } from "@/engine/export/encode";
import { Notice } from "./ui";
export function BrowserCheck() { const [c, setC] = useState<Capabilities | null>(null), [error, setError] = useState<string | null>(null); useEffect(() => { import("@/engine/export/encode").then((m) => m.detectCapabilities()).then(setC, (e) => setError((e as Error).message)); }, []);
  if (error) return <Notice tone="error">{error}</Notice>; return c ? <Notice tone={c.path ? "ok" : "error"}>{c.path === "webcodecs" ? "Ready to render. " : c.path ? "Can render slowly. " : "Cannot render. "}{c.detail}</Notice> : <p className="text-sm text-dim">Checking encoders</p>; }
