import { BlobSource } from "mediabunny";
import type { CastMember } from "@/core/characters";
import { beatId, type Story } from "@/core/story";
import { buildTimeline, type Timeline } from "@/core/timeline";
import { validateVideo, type VideoReport } from "@/core/validate-video";
import { VIDEO, type Language } from "@/core/vocab";
import { mixAudio, type MixLevels } from "./audio/mix";
import { decodeAudio, durationOf, peakOf, repitch, tempoRatio, type Pcm } from "./audio/pcm";
import { speak, ttsProviders, type TtsProviderId } from "./audio/tts";
import { spokenLanguageNote } from "./audio/tts/urdu";
import { encodeVideo, type ExportPath } from "./export/encode";
import { envelopeOf, type Envelope } from "./lipsync";
import type { RenderInput } from "./renderer";

export type Stage = "audio" | "render" | "validation";
export type Progress = { stage: Stage; fraction: number; note: string };
/** `language` is what a generated take was spoken in, which can differ from the story's (Hindi for an Urdu line). */
export type VoiceTake = { pcm: Pcm; source: "saved" | "generated"; language?: Language; /** A saved take the app voiced itself: re-timed like a fresh one. */ base?: Pcm };

export type VoiceOptions = {
  story: Story; cast: CastMember[]; provider: TtsProviderId;
  /** The episode's channel: a voice service that needs a key uses this channel's. */
  channelId?: string;
  /** Signed URLs of takes to reuse (recordings and earlier synthesis), by beat id. */
  saved?: Record<string, string>;
  /** Beat ids of saved takes that are the owner's own recordings: their timing is never changed. Other saved takes were voiced by the app. */
  recorded?: string[];
  /** Keeps a freshly voiced line (at normal tempo) as a saved take, for providers whose voices cost quota. Best effort. */
  onTake?: (beatId: string, pcm: Pcm) => Promise<void>;
  onProgress?: (p: Progress) => void; signal?: AbortSignal;
};

const MAX_TEMPO = 1.25, MIN_TEMPO = 0.85;

/** The script cannot fit 30 to 60 s. Retrying the same script would fail the same way. */
export class LengthError extends Error { override name = "LengthError"; }

/** Produces one clip per spoken line. If the episode misses 30 to 60 s, generated lines are re-read slightly faster or slower. */
export async function prepareVoices(o: VoiceOptions): Promise<{ voices: Record<string, VoiceTake>; timeline: Timeline }> {
  const provider = ttsProviders[o.provider];
  if (!provider.languages.includes(o.story.language)) throw new Error(`${provider.label} cannot speak this episode's language. Choose another voice provider or record the lines.`);
  const lines = o.story.scenes.flatMap((s, si) => s.beats.flatMap((b, bi) => (b.text ? [{ id: beatId(si, bi), text: b.text, character: b.character }] : [])));
  const say = (fraction: number, note: string) => o.onProgress?.({ stage: "audio", fraction, note });
  const voices: Record<string, VoiceTake> = {}, session = new Map<string, unknown>();
  // The first pass goes character by character, so a provider can voice all of a character's lines in one request,
  // and each character's takes are saved before the next one spends quota.
  const byCharacter = [...new Set(lines.map((l) => l.character))].flatMap((c) => lines.filter((l) => l.character === c));
  const run = async (tempo: number) => {
    let i = 0, batched: string | null = null;
    for (const l of tempo === 1 ? byCharacter : lines) {
      if (o.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      say(i++ / lines.length, `Voicing line ${i} of ${lines.length}`);
      const kept = voices[l.id];
      if (kept?.source === "saved") { if (kept.base) kept.pcm = repitch(kept.base, tempoRatio(tempo)); continue; } // never voiced again; only the app's own takes are re-timed
      const url = o.saved?.[l.id];
      if (url && tempo === 1) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`A saved voice clip could not be loaded (${res.status})`);
        const pcm = await decodeAudio(await res.arrayBuffer());
        voices[l.id] = { pcm, source: "saved", ...(o.recorded?.includes(l.id) ? {} : { base: pcm }) };
        continue;
      }
      const member = o.cast.find((c) => c.slug === l.character);
      if (!member) throw new Error(`Character "${l.character}" no longer exists`);
      if (tempo === 1 && provider.prefetch && batched !== l.character) {
        batched = l.character;
        await provider.prefetch({ texts: lines.filter((x) => x.character === l.character && !o.saved?.[x.id]).map((x) => x.text), voice: member.voice, language: o.story.language, channelId: o.channelId, session });
      }
      const pcm = await speak(o.provider, { text: l.text, voice: member.voice, language: o.story.language, tempo, channelId: o.channelId, session });
      voices[l.id] = { pcm, source: "generated", language: pcm.spokenAs ?? o.story.language };
      if (!voices[l.id]!.pcm.samples.length) throw new Error(`The voice provider returned silence for "${l.text}"`);
      // A lost take only costs a request on a retry. A line cut from a batch with a small margin is used but not kept.
      if (tempo === 1 && provider.savesTakes && o.onTake && !pcm.unsure) await o.onTake(l.id, pcm).catch(() => {});
    }
  };
  const needsModel = lines.some((l) => !o.saved?.[l.id]);
  if (needsModel) await provider.prepare?.((note) => say(0, note));
  await run(1);
  const build = () => buildTimeline(o.story, Object.fromEntries(Object.entries(voices).map(([id, v]) => [id, durationOf(v.pcm)])));
  let timeline = build();
  if (timeline.fit !== "ok" && Object.values(voices).some((v) => v.source === "generated" || v.base)) {
    if (Object.values(voices).some((v) => v.source === "generated")) await provider.prepare?.(() => {}); // saved takes are re-timed here, without the voice model
    await run(timeline.fit === "long" ? Math.min(MAX_TEMPO, (timeline.duration / (VIDEO.maxSec - 1)) * 1.05) : Math.max(MIN_TEMPO, (timeline.duration / (VIDEO.minSec + 1)) * 0.95));
    timeline = build();
  }
  say(1, "Voices ready");
  return { voices, timeline };
}

export type ProduceOptions = VoiceOptions & { title: string; seed: number; levels?: MixLevels; subtitles?: boolean; forcePath?: ExportPath };
/** `voiceNote` says which language the voices were spoken in when that is worth logging (Urdu, or a Hindi fallback). */
export type Produced = { blob: Blob; thumbnail: Blob; report: VideoReport; timeline: Timeline; voices: Record<string, VoiceTake>; path: ExportPath; voiceNote: string | null };

export const envelopesFor = (voices: Record<string, VoiceTake>): Record<string, Envelope> => Object.fromEntries(Object.entries(voices).map(([id, v]) => [id, envelopeOf(v.pcm.samples, v.pcm.sampleRate)]));
export const pcmFor = (voices: Record<string, VoiceTake>): Record<string, Pcm> => Object.fromEntries(Object.entries(voices).map(([id, v]) => [id, v.pcm]));

/** Script in, verified MP4 out. The dashboard and the unattended worker both call this. */
export async function produceEpisode(o: ProduceOptions): Promise<Produced> {
  const { voices, timeline } = await prepareVoices(o);
  if (timeline.fit !== "ok") throw new LengthError(`The episode is ${timeline.duration.toFixed(1)}s long but must be ${VIDEO.minSec} to ${VIDEO.maxSec}s. Edit the script or generate a new one.`);
  const audio = await mixAudio(timeline, pcmFor(voices), o.seed, o.levels);
  if (peakOf(audio.getChannelData(0)) < 0.01) throw new Error("The soundtrack is silent");
  const input: RenderInput = { timeline, cast: o.cast, title: o.title, envelopes: envelopesFor(voices), subtitles: o.subtitles };
  const { blob, path, thumbnail } = await encodeVideo({ input, audio, signal: o.signal, forcePath: o.forcePath, onProgress: (fraction, note) => o.onProgress?.({ stage: "render", fraction, note }) });
  o.onProgress?.({ stage: "validation", fraction: 0.5, note: "Checking the finished file" });
  const report = await validateVideo(new BlobSource(blob), blob.size);
  if (!report.ok) throw new Error(`The rendered file failed validation: ${report.problems.join("; ")}`);
  o.onProgress?.({ stage: "validation", fraction: 1, note: "Verified" });
  const voiceNote = spokenLanguageNote(o.story.language, Object.values(voices).flatMap((v) => (v.source === "generated" && v.language ? [v.language] : [])));
  return { blob, thumbnail, report, timeline, voices, path, voiceNote };
}
