import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CharacterEditor } from "@/components/character-editor";
import { PageTitle } from "@/components/ui";
import { PRESET_CHARACTERS } from "@/core/characters";
import { uuid } from "@/server/http";
import { requirePage } from "@/server/page";
import { currentChannel } from "@/server/services/common";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Character" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, { db, user } = await requirePage(), channelId = (await currentChannel(user.id)).id;
  if (id === "new") return <><PageTitle title="New character" /><CharacterEditor id={null} channelId={channelId} initial={{ ...PRESET_CHARACTERS[0]!, slug: "", name: "", personality: "", description: "" }} /></>;
  if (!uuid.safeParse(id).success) notFound(); const c = must(await db.from("characters").select("*").eq("id", id).limit(1))[0]; if (!c) notFound();
  return <><PageTitle title={c.name} /><CharacterEditor id={c.id} channelId={channelId} initial={{ slug: c.slug, name: c.name, personality: c.personality, description: c.description, appearance: c.appearance, voice: c.voice, active: c.active }} /></>;
}
