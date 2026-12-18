import type { Metadata } from "next";
import Link from "next/link";
import { CharacterSvg } from "@/components/character-svg";
import { LinkButton, PageTitle } from "@/components/ui";
import { requirePage } from "@/server/page";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Characters" };
export default async function Page() {
  const { db } = await requirePage(), list = must(await db.from("characters").select("*").order("created_at"));
  return <><PageTitle title="Characters" actions={<LinkButton href="/characters/new" variant="primary">New character</LinkButton>}>Your recurring cast. Each character is drawn from its saved settings, so it looks and sounds the same in every episode.</PageTitle>
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{list.map((c) => <li key={c.id}><Link href={`/characters/${c.id}`} className={`block h-full rounded-2xl border border-line bg-panel p-4 transition-colors hover:border-sun ${c.active ? "" : "opacity-50"}`}><CharacterSvg appearance={c.appearance} label={c.name} className="mx-auto h-52" /><h2 className="mt-3 font-bold">{c.name}{!c.active && <span className="ml-2 text-xs font-normal text-dim">resting</span>}</h2><p className="mt-1 line-clamp-3 text-sm text-dim">{c.personality}</p></Link></li>)}</ul></>;
}
