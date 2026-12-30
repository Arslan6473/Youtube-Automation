import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PRESET_CHARACTERS } from "@/core/characters";
import { CharacterSvg } from "@/components/character-svg";
import { LoginForm } from "@/components/login-form";
import { isConfigured } from "@/server/env";
import { currentUser } from "@/server/http";
export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";
export default async function Login() {
  if (!isConfigured()) redirect("/setup"); if (await currentUser()) redirect("/dashboard");
  return <main className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
    <div className="flex items-center justify-center px-6 py-12"><div className="w-full max-w-sm"><h1 className="text-4xl font-bold tracking-tight">Cartoon Factory</h1><p className="mb-8 mt-2 text-dim">One original comedy Short a day, written, voiced and animated for you to approve.</p><LoginForm /><p className="mt-8 text-xs text-dim"><Link href="/privacy" className="underline">Privacy policy</Link> · <Link href="/terms" className="underline">Terms of service</Link></p></div></div>
    <div className="relative hidden items-end justify-center overflow-hidden bg-sun lg:flex"><div className="flex w-full items-end justify-center px-6 pb-10">{[6, 0, 1, 5].map((i) => <CharacterSvg key={i} animate appearance={PRESET_CHARACTERS[i]!.appearance} action={i === 6 ? "wave" : i === 0 ? "laugh" : "idle"} expression={i === 5 ? "smug" : "happy"} label={PRESET_CHARACTERS[i]!.name} className="-mx-6 w-1/3" />)}</div></div>
  </main>;
}
