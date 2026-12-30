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

/**
 * Why Gemini did not return speech. Only `refused` and `no_audio` say anything about the language, so only they send an
 * Urdu line to Hindi; `unavailable` is retried; `auth`, `quota` and `config` would fail the same way in any language.
 */
/** Shown when the renderer stops voicing because Gemini's free daily limit ran out; the episode waits for the next run. */
export const QUOTA_USED_UP = "Gemini's free voice limit is used up for today; it will try again on the next run.";

export const TTS_FAILURES = ["auth", "quota", "config", "refused", "no_audio", "unavailable"] as const;
export type TtsFailure = (typeof TTS_FAILURES)[number];
export const TTS_FAILURE_STATUS: Record<TtsFailure, number> = { auth: 403, quota: 429, config: 502, refused: 422, no_audio: 502, unavailable: 503 };

/** Classifies a Gemini error reply. `status` 0 means the request never got an answer (network error or timeout). */
export function classifyGeminiFailure(status: number, message: string): TtsFailure {
  // The status decides first; the message only tells apart the kinds of 400.
  if (status === 429) return "quota";
  if (status === 0 || status === 408 || status >= 500) return "unavailable";
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "config";
  if (/api[ _-]?key|permission|unauthori[sz]ed|unauthenticated/i.test(message)) return "auth";
  if (/quota|rate.?limit|resource.?exhausted/i.test(message)) return "quota";
  return "refused";
}

/** What the owner reads for each failure. */
export function geminiFailureMessage(reason: TtsFailure, detail: string): string {
  const d = detail.slice(0, 300);
  switch (reason) {
    case "auth": return `Gemini TTS: the Gemini key was refused (${d}). Check it on the AI Providers page.`;
    case "quota": return `Gemini TTS: the free-tier limit was reached (${d}). Try later or switch the voice provider.`;
    case "config": return `Gemini TTS: the voice model was not found (${d}). Check GEMINI_TTS_MODEL.`;
    case "unavailable": return `Gemini TTS is unavailable right now (${d}).`;
    case "no_audio": return "Gemini TTS returned no audio";
    case "refused": return `Gemini TTS refused this line (${d})`;
  }
}

/**
 * A saved take records its voice provider in audio_assets.provider. When the take was spoken in another language than
 * the episode's (Hindi for an Urdu line), that language follows a colon: "gemini:hi". No schema change is needed.
 */
export const takeProvider = (provider: string, spokenAs?: Language | null) => (spokenAs ? `${provider}:${spokenAs}` : provider);
export const takeSpokenAs = (provider: string | null | undefined): Language | null => (provider?.split(":")[1] as Language | undefined) ?? null;

/** The words sent to Gemini. Several lines are one paragraph each, with a request for a long pause after each. */
export function speechPrompt(style: string, lines: string[]): string {
  if (lines.length === 1) return `Say in ${style}: ${lines[0]}`;
  return `Say in ${style}. Read each paragraph below in order as a separate line, and leave about one and a half seconds of silence after each one:\n\n${lines.join("\n\n")}`;
}

/** Seconds Gemini asks us to wait after a quota reply, from its RetryInfo ("37s") or a Retry-After header. */
export function retryAfter(body: unknown, header: string | null): number | null {
  const details = (body as { error?: { details?: { retryDelay?: string }[] } } | null)?.error?.details ?? [];
  const delay = details.map((d) => /^(\d+(?:\.\d+)?)s$/.exec(d.retryDelay ?? "")?.[1]).find(Boolean) ?? header;
  const n = delay === null || delay === undefined ? NaN : Number(delay);
  return Number.isFinite(n) && n >= 0 ? Math.ceil(n) : null;
}
