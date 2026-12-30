import { QUOTA_USED_UP, ttsLanguages } from "@/core/tts-languages";
import type { Language } from "@/core/vocab";
import type { VoiceProfile } from "@/core/characters";
import { apiFetch } from "@/lib/api";
import { estimateSpeechSec } from "@/core/story";
import { decodeAudio, repitch, tempoRatio, type Pcm } from "../pcm";
import { forceSplit, splitOnSilences } from "../split";
import { TtsError, type TtsProvider } from "./types";
import { withHindiFallback } from "./urdu";

type Take = { pcm: Pcm; spoken: Language; unsure?: boolean };
/** A batch stays well inside the route's time limit: at most this many lines and seconds of expected speech. */
export const BATCH = { lines: 6, seconds: 25 };
/** Splits one character's lines into batches no bigger than `BATCH`, in order. */
export function batchesOf(texts: string[]): string[][] {
  const out: string[][] = []; let cur: string[] = [], sec = 0;
  for (const t of texts) { const d = estimateSpeechSec(t); if (cur.length && (cur.length >= BATCH.lines || sec + d > BATCH.seconds)) { out.push(cur); cur = []; sec = 0; } cur.push(t); sec += d; }
  if (cur.length) out.push(cur); return out;
}
/** Failures that per-line requests would hit too, so they stop the render instead of falling back. */
const HARD = new Set(["quota", "auth", "config", "no_key"]);
/** Lines that had to be read as Hindi, so a later render of the same line (a retry) does not ask for Urdu again. */
const hindiLines = new Set<string>();
const rememberHindi = (key: string) => { if (hindiLines.size >= 500) hindiLines.delete(hindiLines.values().next().value!); hindiLines.add(key); };
const keyOf = (channelId: string | undefined, voice: VoiceProfile, language: Language, text: string) => JSON.stringify([channelId ?? "", voice.geminiVoice, language, text]);

export { QUOTA_USED_UP };
/**
 * Gemini's free tier allows about 3 voice requests a minute, so requests from this page are spaced `ms` apart.
 * A quota reply is waited out once (when Gemini says for how long, up to a minute), then the render stops as retryable.
 */
export const geminiPacing = { ms: 21_000, maxWaitMs: 65_000, sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) };
let nextSlot = 0;
async function pace() { const wait = nextSlot - Date.now(); if (wait > 0) await geminiPacing.sleep(wait); nextSlot = Date.now() + geminiPacing.ms; }

type Ask = { text?: string; lines?: string[]; voice: string; language: Language; channelId?: string };
async function ask(body: Ask): Promise<ArrayBuffer> {
  for (let attempt = 1; ; attempt++) {
    await pace();
    const res = await apiFetch("/api/tts", body);
    if (res.ok) return res.arrayBuffer();
    const b = await res.json().catch(() => null), reason: string | undefined = b?.reason;
    if (reason === "quota") {
      const wait = Number(b?.retryAfter ?? geminiPacing.ms / 1000) * 1000;
      if (attempt === 1 && wait <= geminiPacing.maxWaitMs) { await geminiPacing.sleep(Math.max(0, wait - geminiPacing.ms)); continue; } // pace() adds the rest
      throw new TtsError(b?.detail ? `${QUOTA_USED_UP} Google said: ${String(b.detail).slice(0, 300)}` : QUOTA_USED_UP, 429, "quota");
    }
    throw new TtsError(b?.error ?? `Gemini TTS failed (${res.status})`, res.status, reason);
  }
}

/** Calls our own server route, which holds the Gemini key. Tempo is applied here, so one request per line is enough. */
export const geminiProvider: TtsProvider = {
  id: "gemini", label: "Gemini TTS", note: "Expressive voices with Hindi and Urdu support (Urdu lines it cannot say are read as Hindi). Uses your Gemini key and its free-tier quota.", languages: ttsLanguages.gemini, savesTakes: true,
  /**
   * Voices all of one character's lines in a single request, read with long pauses, and cuts the reply back into lines
   * for `synthesize` to find in the session. An unclear cut falls back to the quietest points (used, never kept); only a
   * failed batch or an implausible recording makes the lines be voiced one by one.
   */
  async prefetch({ texts, voice, language, channelId, session }) {
    for (const todo of batchesOf([...new Set(texts)].filter((t) => !session.has(keyOf(channelId, voice, language, t))))) {
      if (todo.length < 2) continue;
      const keys = todo.map((t) => keyOf(channelId, voice, language, t));
      let got: { result: ArrayBuffer; language: Language };
      try { got = await withHindiFallback(language, (l) => ask({ lines: todo, voice: voice.geminiVoice, language: l, channelId }), { hindiFirst: keys.every((k) => hindiLines.has(k)) }); } catch (e) {
        if ((e as Error).name === "AbortError" || HARD.has((e as TtsError).reason ?? "") || [401, 403, 404, 409].includes((e as TtsError).status ?? 0)) throw e;
        continue; // the batch failed for another reason (too long, refused in both languages): these lines are voiced one by one
      }
      // A batch read without clear pauses is cut at its quietest points rather than voiced again line by line.
      const audio = await decodeAudio(got.result), cut = splitOnSilences(audio, todo) ?? forceSplit(audio, todo);
      if (!cut) continue;
      cut.parts.forEach((pcm, i) => { session.set(keys[i]!, { pcm, spoken: got.language, unsure: !cut.sure } satisfies Take); if (got.language !== language) rememberHindi(keys[i]!); });
    }
  },
  async synthesize({ text, voice, language, tempo, channelId, session }) {
    const key = keyOf(channelId, voice, language, text);
    let take = session?.get(key) as Take | undefined;
    if (!take) {
      // Urdu lines that Gemini refuses are spoken again as Hindi from the same text.
      const { result, language: spoken } = await withHindiFallback(language, (l) => ask({ text, voice: voice.geminiVoice, language: l, channelId }), { hindiFirst: hindiLines.has(key) });
      take = { pcm: await decodeAudio(result), spoken };
      if (spoken !== language) rememberHindi(key);
      session?.set(key, take);
    }
    const pcm = repitch(take.pcm, tempoRatio(tempo));
    return { ...pcm, ...(take.spoken !== language ? { spokenAs: take.spoken } : {}), ...(take.unsure ? { unsure: true } : {}) };
  },
};
