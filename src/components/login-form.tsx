"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { Button, Field, Notice } from "./ui";
export function LoginForm() {
  const router = useRouter(), [mode, setMode] = useState<"signin" | "signup">("signin"), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [sent, setSent] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setError(null);
    try { const r = await api<{ confirm: boolean }>("/api/auth/signin", { mode, email: f.get("email"), password: f.get("password") }); if (r.confirm) setSent(true); else { router.replace("/dashboard"); router.refresh(); } } catch (x) { setError((x as Error).message); } finally { setBusy(false); } };
  if (sent) return <Notice tone="ok">Check your inbox and confirm your email address, then sign in here.</Notice>;
  return <form onSubmit={submit} className="space-y-4">
    <Field label="Email">{(id) => <input id={id} name="email" type="email" required autoComplete="email" className="field" />}</Field>
    <Field label="Password">{(id) => <input id={id} name="password" type="password" required minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} className="field" />}</Field>
    {error && <Notice tone="error">{error}</Notice>}
    <Button type="submit" variant="primary" busy={busy} className="w-full">{mode === "signin" ? "Sign in" : "Create account"}</Button>
    <p className="text-sm text-dim">{mode === "signin" ? "First time here?" : "Already have an account?"} <button type="button" className="font-semibold text-sun hover:underline" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(null); }}>{mode === "signin" ? "Create account" : "Sign in"}</button></p></form>;
}
