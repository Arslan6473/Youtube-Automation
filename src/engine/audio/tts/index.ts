import { normalize, trimSilence, type Pcm } from "../pcm";
import { babbleProvider } from "./babble";
import { geminiProvider } from "./gemini";
import { kokoroProvider } from "./kokoro";
import type { TtsProvider, TtsProviderId, TtsRequest } from "./types";

export * from "./types";
export const ttsProviders: Record<TtsProviderId, TtsProvider> = { kokoro: kokoroProvider, gemini: geminiProvider, babble: babbleProvider };

/** One entry point so every provider returns trimmed audio at a matching level. */
export async function speak(provider: TtsProviderId, req: TtsRequest): Promise<Pcm> {
  return normalize(trimSilence(await ttsProviders[provider].synthesize(req)));
}
