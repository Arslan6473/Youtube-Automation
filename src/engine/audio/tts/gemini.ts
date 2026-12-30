import { ttsLanguages } from "@/core/tts-languages";
import { apiFetch } from "@/lib/api";
import { decodeAudio, repitch } from "../pcm";
import { TtsError, type TtsProvider } from "./types";
import { withHindiFallback } from "./urdu";

/** Calls our own server route, which holds the Gemini key. */
export const geminiProvider: TtsProvider = {
  id: "gemini", label: "Gemini TTS", note: "Expressive voices with Hindi and Urdu support (Urdu lines it cannot say are read as Hindi). Uses your Gemini key and its free-tier quota.", languages: ttsLanguages.gemini,
  async synthesize({ text, voice, language, tempo, channelId }) {
    // Urdu lines that Gemini fails or refuses are spoken again as Hindi from the same text.
    const { result, language: spoken } = await withHindiFallback(language, async (l) => {
      const res = await apiFetch("/api/tts", { text, voice: voice.geminiVoice, language: l, channelId });
      if (!res.ok) throw new TtsError((await res.json().catch(() => null))?.error ?? `Gemini TTS failed (${res.status})`, res.status);
      return res.arrayBuffer();
    });
    const pcm = repitch(await decodeAudio(result), 1 + (tempo - 1) * 0.6);
    return spoken === language ? pcm : { ...pcm, spokenAs: spoken };
  },
};
