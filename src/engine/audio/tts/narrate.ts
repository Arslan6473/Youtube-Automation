import type { Pcm } from "../pcm";
import { splitOnSilences } from "../split";

/** Splits a narration script into sentences, at Urdu, Hindi and Latin sentence ends and at line breaks. */
export function splitSentences(script: string): string[] {
  return script.split(/\n+/).flatMap((para) => para.match(/[^.!?۔؟।]+[.!?۔؟।]*/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

/**
 * Narrator mode, for formats with one voice (tech, city, trending; not used by any channel yet): the whole script is
 * voiced in one request, `voiceLines`, which must read the sentences with a long pause after each, then cut back into
 * one clip per sentence. Returns null when the cut is not certain, so the caller can voice sentences one by one.
 */
export async function narrate(script: string, voiceLines: (sentences: string[]) => Promise<Pcm>): Promise<{ sentence: string; pcm: Pcm }[] | null> {
  const sentences = splitSentences(script);
  if (!sentences.length) return [];
  const cut = splitOnSilences(await voiceLines(sentences), sentences);
  return cut && sentences.map((sentence, i) => ({ sentence, pcm: cut.parts[i]! }));
}
