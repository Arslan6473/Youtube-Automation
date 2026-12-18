import "server-only";
import type { EpisodeRow } from "../db/types";
import { getCast, getSettings, getStory, signedUrls } from "./common";
import { savedTakes } from "./episodes";
import type { PlayerProps } from "@/components/player";
/** Everything the preview player needs for one episode. */
export async function playerData(ep: EpisodeRow): Promise<PlayerProps | null> {
  const story = await getStory(ep); if (!story) return null;
  const cast = await getCast(ep), [takes, s] = await Promise.all([savedTakes(ep, story, cast), getSettings(ep.user_id)]), urls = await signedUrls(takes.map((t) => t.path));
  return { story, cast, title: ep.metadata?.title ?? story.title, seed: ep.seed, provider: s.tts_provider, subtitles: s.subtitles, levels: { voice: s.voice_volume, music: s.music_volume, sfx: s.sfx_volume }, saved: Object.fromEntries(takes.flatMap((t) => (urls[t.path] ? [[t.beat_id, urls[t.path]!]] : []))) };
}
