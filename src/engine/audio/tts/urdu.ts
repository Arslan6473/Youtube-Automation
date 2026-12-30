import type { Language } from "@/core/vocab";
import { TtsError } from "./types";

/** Failures that have nothing to do with the language (no key, quota, someone else's channel): Hindi would fail the same way. */
const NOT_LANGUAGE = new Set([401, 403, 404, 409, 429]);

/**
 * Speaks an Urdu line as Urdu, and if that fails or is refused, the same text as Hindi: spoken Urdu and Hindi are
 * mutually intelligible. Other languages are spoken once, as asked. Returns the language that was actually used.
 */
export async function withHindiFallback<T>(language: Language, say: (l: Language) => Promise<T>): Promise<{ result: T; language: Language }> {
  if (language !== "ur") return { result: await say(language), language };
  try { return { result: await say("ur"), language: "ur" }; } catch (e) {
    if ((e as Error).name === "AbortError" || (e instanceof TtsError && e.status !== undefined && NOT_LANGUAGE.has(e.status))) throw e;
    try { return { result: await say("hi"), language: "hi" }; } catch (h) {
      throw new TtsError(`Gemini could not voice this line in Urdu (${(e as Error).message}) or in Hindi (${(h as Error).message})`, h instanceof TtsError ? h.status : undefined);
    }
  }
}

const NAMES: Partial<Record<Language, string>> = { ur: "Urdu", hi: "Hindi", en: "English", hinglish: "Roman Urdu" };
/** One log line saying which language the generated lines were spoken in, or null when every line was spoken as asked. */
export function spokenLanguageNote(wanted: Language, spoken: Language[]): string | null {
  const other = spoken.filter((l) => l !== wanted);
  if (!other.length) return wanted === "ur" && spoken.length ? `Voices: all ${spoken.length} generated lines spoken in Urdu` : null;
  const counts = Object.entries(Object.groupBy(other, (l) => l)).map(([l, xs]) => `${xs!.length} in ${NAMES[l as Language] ?? l}`);
  return `Voices: ${spoken.length - other.length} generated lines spoken in ${NAMES[wanted] ?? wanted}, ${counts.join(", ")} because Gemini could not speak ${NAMES[wanted] ?? wanted} for them`;
}
