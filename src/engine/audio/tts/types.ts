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
  prepare?(onProgress: (message: string) => void): Promise<void>;
  synthesize(req: TtsRequest): Promise<Pcm>;
}
/** `status` is the HTTP status of a server-side voice, and `reason` the server's classification of the failure, when there was one. */
export class TtsError extends Error { constructor(m: string, readonly status?: number, readonly reason?: string) { super(m); this.name = "TtsError"; } }
