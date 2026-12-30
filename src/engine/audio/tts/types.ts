import type { VoiceProfile } from "@/core/characters";
import type { Language } from "@/core/vocab";
import type { Pcm } from "../pcm";

export const TTS_PROVIDERS = ["kokoro", "gemini", "babble"] as const;
export type TtsProviderId = (typeof TTS_PROVIDERS)[number];

export type TtsRequest = { text: string; voice: VoiceProfile; language: Language; /** Extra tempo applied when an episode runs long. */ tempo: number; /** The episode's channel, so a server-side voice uses that channel's key. */ channelId?: string;
  /** Lives for one render: a provider that applies tempo itself keeps each line's raw audio here, so re-timing costs no new requests. */
  session?: Map<string, unknown> };
export interface TtsProvider {
  id: TtsProviderId;
  label: string;
  note: string;
  languages: readonly Language[];
  /** Its voices cost quota, so generated lines are kept as saved takes and a retry never asks again. */
  savesTakes?: boolean;
  prepare?(onProgress: (message: string) => void): Promise<void>;
  /** Voices several lines of one character in one go, filling `session` for `synthesize`. */
  prefetch?(req: { texts: string[]; voice: VoiceProfile; language: Language; channelId?: string; session: Map<string, unknown> }): Promise<void>;
  synthesize(req: TtsRequest): Promise<Pcm>;
}
/** `status` is the HTTP status of a server-side voice, and `reason` the server's classification of the failure, when there was one. */
export class TtsError extends Error { constructor(m: string, readonly status?: number, readonly reason?: string) { super(m); this.name = "TtsError"; } }
