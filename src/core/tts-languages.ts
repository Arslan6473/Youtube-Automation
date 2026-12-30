import type { Language } from "./vocab";
type Provider = "kokoro" | "gemini" | "babble";
export const ttsLanguages: Record<Provider, readonly Language[]> = { kokoro: ["en", "hinglish"], gemini: ["en", "hinglish", "hi", "ur"], babble: ["en", "hinglish", "hi", "ur"] };

export const KOKORO_URDU = "Kokoro cannot speak Urdu. Choose Gemini TTS for Urdu channels.";
export const URDU_NEEDS_GEMINI_KEY = "Urdu voices need a Gemini API key, and this channel has none. Add a Gemini key on the AI Providers page (for this channel or for all channels), then retry the episode.";

/** Why this voice cannot speak this language, or null. `hasGeminiKey` only matters for Urdu, which only Gemini speaks aloud. */
export function voiceProblem(language: Language, provider: Provider, hasGeminiKey: boolean): string | null {
  if (language === "ur" && provider === "kokoro") return KOKORO_URDU;
  if (!ttsLanguages[provider].includes(language)) return "The selected voice provider cannot speak this language. Choose Gemini TTS or the babble voice.";
  if (language === "ur" && provider === "gemini" && !hasGeminiKey) return URDU_NEEDS_GEMINI_KEY;
  return null;
}

/**
 * The voice provider to save with a settings change. Asking for Kokoro together with Urdu is refused (null);
 * switching a Kokoro channel to Urdu moves it to Gemini, the only voice that speaks Urdu.
 */
export function providerForSettings(language: Language, provider: Provider, providerChosen: boolean): Provider | null {
  if (language !== "ur" || provider !== "kokoro") return provider;
  return providerChosen ? null : "gemini";
}

/** The providers a picker should offer for a language: Kokoro is hidden for Urdu. */
export const voiceOptionsFor = <T extends Provider>(language: Language, all: readonly T[]): T[] => all.filter((p) => !(language === "ur" && p === "kokoro"));

/**
 * How Gemini is asked to read a line. Urdu asks for Pakistani Urdu (ur-PK). Hindi given Urdu-script text is the fallback
 * for an Urdu line Gemini would not speak: the same words, read aloud as Hindi (hi-IN).
 */
export function speechStyle(language: Language, text: string): string {
  if (language === "ur") return "natural, lively conversational Urdu as spoken in Pakistan (Urdu, ur-PK), reading this Urdu script aloud";
  if (language === "hi") return /[\u0600-\u06FF]/.test(text) ? "lively conversational Hindi (Hindi, hi-IN), reading these Urdu-script words aloud as they sound" : "lively conversational Hindi";
  return language === "hinglish" ? "casual Hindi/Urdu written in Roman letters" : "a lively cartoon comedy tone";
}
