import { normalize, trimSilence, type Pcm } from "../pcm";
import { babbleProvider } from "./babble";
import { geminiProvider } from "./gemini";
import { kokoroProvider } from "./kokoro";
import type { TtsProvider, TtsProviderId, TtsRequest } from "./types";

export * from "./types";
export const ttsProviders: Record<TtsProviderId, TtsProvider> = { kokoro: kokoroProvider, gemini: geminiProvider, babble: babbleProvider };

/** One entry point so every provider returns trimmed audio at a matching level. */
export async function speak(provider: TtsProviderId, req: TtsRequest): Promise<Pcm> {
  const raw = await ttsProviders[provider].synthesize(req), out = normalize(trimSilence(raw));
  return raw.spokenAs || raw.unsure ? { ...out, ...(raw.spokenAs ? { spokenAs: raw.spokenAs } : {}), ...(raw.unsure ? { unsure: true } : {}) } : out;
}
