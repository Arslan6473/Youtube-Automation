import Link from "next/link";
import type { ReactNode } from "react";

/** A plain public page for the privacy policy and terms that Google's consent screen links to. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return <main className="mx-auto max-w-2xl px-6 py-12 text-sm leading-relaxed [&_h2]:mb-2 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:mb-3 [&_ul]:mb-3">
    <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
    <p className="text-dim">Cartoon Factory · last updated {updated}</p>
    {children}
    <p className="mt-10 text-dim"><Link href="/privacy" className="underline">Privacy policy</Link> · <Link href="/terms" className="underline">Terms of service</Link> · <Link href="/login" className="underline">Sign in</Link></p>
  </main>;
}
