import type { Language } from "@/core/vocab";
import { TtsError } from "./types";

/** Our own refusals without a reason (signed out, someone else's channel, our rate limit): no other attempt can help. */
const APP_ERRORS = new Set([400, 401, 403, 404, 409, 429]);

type Next = "hindi" | "retry" | "stop";
/**
 * What to do after an Urdu attempt failed. Gemini refusing the line or returning no audio is about the language, so
 * Hindi is tried. Gemini being unavailable is retried once in Urdu. A bad key, quota or missing model would fail the same
 * way in Hindi, so nothing else is tried.
 */
export function afterUrduFailure(e: unknown): Next {
  if ((e as Error)?.name === "AbortError") return "stop";
  if (!(e instanceof TtsError)) return "retry"; // the browser could not reach our server
  switch (e.reason) {
    case "refused": case "no_audio": return "hindi";
    case "unavailable": return "retry";
    case undefined: return e.status !== undefined && APP_ERRORS.has(e.status) ? "stop" : "retry";
    default: return "stop"; // auth, quota, config, no_key
  }
}

/**
 * Speaks an Urdu line as Urdu, and if Gemini refuses it or returns no audio, the same text as Hindi: spoken Urdu and
 * Hindi are understood by the same listeners. An unavailable service is retried once in Urdu before Hindi. `hindiFirst`
 * skips Urdu for a line already known to fall back. Other languages are spoken once, as asked. Never English, never silence.
 */
export async function withHindiFallback<T>(language: Language, say: (l: Language) => Promise<T>, o: { hindiFirst?: boolean } = {}): Promise<{ result: T; language: Language }> {
  if (language !== "ur") return { result: await say(language), language };
  if (!o.hindiFirst) {
    let urdu: unknown;
    for (let attempt = 1; ; attempt++) {
      try { return { result: await say("ur"), language: "ur" }; } catch (e) {
        urdu = e; const next = afterUrduFailure(e);
        if (next === "stop") throw e;
        if (next === "retry" && attempt < 2) continue;
        break;
      }
    }
    try { return { result: await say("hi"), language: "hi" }; } catch (h) {
      throw new TtsError(`This line could not be voiced in Urdu (${(urdu as Error).message}) or in Hindi (${(h as Error).message})`, h instanceof TtsError ? h.status : undefined, h instanceof TtsError ? h.reason : undefined);
    }
  }
  return { result: await say("hi"), language: "hi" };
}

const NAMES: Partial<Record<Language, string>> = { ur: "Urdu", hi: "Hindi", en: "English", hinglish: "Roman Urdu" };
/** One log line saying which language the generated lines were spoken in, or null when every line was spoken as asked. */
export function spokenLanguageNote(wanted: Language, spoken: Language[]): string | null {
  const other = spoken.filter((l) => l !== wanted), name = NAMES[wanted] ?? wanted;
  if (!other.length) return wanted === "ur" && spoken.length ? `Voices: all ${spoken.length} generated lines spoken in Urdu` : null;
  const counts = Object.entries(Object.groupBy(other, (l) => l)).map(([l, xs]) => `${xs!.length} in ${NAMES[l as Language] ?? l}`);
  return `Voices: ${spoken.length - other.length} generated lines spoken in ${name}, ${counts.join(", ")} because they could not be voiced in ${name}`;
}
