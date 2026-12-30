import { ttsLanguages } from "@/core/tts-languages";
import { apiFetch } from "@/lib/api";
import { decodeAudio, repitch } from "../pcm";
import { TtsError, type TtsProvider } from "./types";

/** Calls our own server route, which holds the Gemini key. */
export const geminiProvider: TtsProvider = {
  id: "gemini", label: "Gemini TTS", note: "Expressive voices with Hindi support. Uses your Gemini key and its free-tier quota.", languages: ttsLanguages.gemini,
  async synthesize({ text, voice, language, tempo, channelId }) {
    const res = await apiFetch("/api/tts", { text, voice: voice.geminiVoice, language, channelId });
    if (!res.ok) throw new TtsError((await res.json().catch(() => null))?.error ?? `Gemini TTS failed (${res.status})`);
    return repitch(await decodeAudio(await res.arrayBuffer()), 1 + (tempo - 1) * 0.6);
  },
};
