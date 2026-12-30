import type { Metadata } from "next";
import { AudioStudio } from "@/components/audio-studio";
import { EpisodePicker } from "@/components/episode-picker";
import { Empty, PageTitle } from "@/components/ui";
import { beatId } from "@/core/story";
import { takeSpokenAs } from "@/core/tts-languages";
import { requirePage } from "@/server/page";
import { currentChannel } from "@/server/services/common";
import { playerData } from "@/server/services/player-data";
import { must } from "@/server/supabase";
export const metadata: Metadata = { title: "Audio Studio" };
export default async function Page({ searchParams }: { searchParams: Promise<{ episode?: string }> }) {
  const { db, user } = await requirePage(), s = await currentChannel(user.id), { episode } = await searchParams, list = must(await db.from("episodes").select("id, title").eq("channel_id", s.id).not("story", "is", null).order("created_at", { ascending: false }).limit(50)), id = list.find((e) => e.id === episode)?.id ?? list[0]?.id;
  const ep = id ? must(await db.from("episodes").select("*").eq("id", id).single()) : null, data = ep && (await playerData(ep)), takes = id ? must(await db.from("audio_assets").select("beat_id, source, provider").eq("episode_id", id)) : [];
  const lines = data ? data.story.scenes.flatMap((sc, si) => sc.beats.flatMap((b, bi) => { const k = beatId(si, bi); return b.text ? [{ id: k, text: b.text, character: b.character, url: data.saved[k] ?? null, source: data.saved[k] ? takes.find((t) => t.beat_id === k)?.source ?? null : null, spokenAs: data.saved[k] ? takeSpokenAs(takes.find((t) => t.beat_id === k)?.provider) : null }] : []; })) : [];
  return <><PageTitle title="Audio Studio">Choose who does the talking, set levels, and record your own voice for any line.</PageTitle>{id && <EpisodePicker path="/audio" value={id} episodes={list} />}<AudioStudio key={`${s.id}:${id ?? "none"}`} episodeId={id ?? null} language={ep?.language ?? "en"} channelLanguage={s.language} lines={lines} cast={data?.cast ?? []} settings={{ channelId: s.id, tts_provider: s.tts_provider, voice_volume: s.voice_volume, music_volume: s.music_volume, sfx_volume: s.sfx_volume }} locked={["uploading", "published", "rendering"].includes(ep?.status ?? "")} />{!id && <Empty title="No lines to voice yet">Generate an episode to record or preview its dialogue.</Empty>}</>;
}
