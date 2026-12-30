import { ttsLanguages } from "@/core/tts-languages";
import type { Language } from "@/core/vocab";
import { apiFetch } from "@/lib/api";
import { decodeAudio, repitch, type Pcm } from "../pcm";
import { TtsError, type TtsProvider } from "./types";
import { withHindiFallback } from "./urdu";

type Take = { pcm: Pcm; spoken: Language };
/** Lines that had to be read as Hindi, so a later render of the same line (a retry) does not ask for Urdu again. */
const hindiLines = new Set<string>();
const rememberHindi = (key: string) => { if (hindiLines.size >= 500) hindiLines.delete(hindiLines.values().next().value!); hindiLines.add(key); };

/** Calls our own server route, which holds the Gemini key. Tempo is applied here, so one request per line is enough. */
export const geminiProvider: TtsProvider = {
  id: "gemini", label: "Gemini TTS", note: "Expressive voices with Hindi and Urdu support (Urdu lines it cannot say are read as Hindi). Uses your Gemini key and its free-tier quota.", languages: ttsLanguages.gemini,
  async synthesize({ text, voice, language, tempo, channelId, session }) {
    const key = JSON.stringify([channelId ?? "", voice.geminiVoice, language, text]);
    let take = session?.get(key) as Take | undefined;
    if (!take) {
      // Urdu lines that Gemini refuses are spoken again as Hindi from the same text.
      const { result, language: spoken } = await withHindiFallback(language, async (l) => {
        const res = await apiFetch("/api/tts", { text, voice: voice.geminiVoice, language: l, channelId });
        if (!res.ok) { const body = await res.json().catch(() => null); throw new TtsError(body?.error ?? `Gemini TTS failed (${res.status})`, res.status, body?.reason); }
        return res.arrayBuffer();
      }, { hindiFirst: hindiLines.has(key) });
      take = { pcm: await decodeAudio(result), spoken };
      if (spoken !== language) rememberHindi(key);
      session?.set(key, take);
    }
    const pcm = repitch(take.pcm, 1 + (tempo - 1) * 0.6);
    return take.spoken === language ? pcm : { ...pcm, spokenAs: take.spoken };
  },
};
