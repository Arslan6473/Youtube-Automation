import { ttsLanguages } from "@/core/tts-languages";
import type { TtsProvider } from "./types";

/**
 * Cartoon gibberish: one pitched vowel blip per syllable. It needs no model and no network, so an episode
 * can always be voiced. Captions carry the meaning.
 */
const VOWELS: Record<string, [number, number]> = { a: [800, 1250], e: [480, 1900], i: [310, 2200], o: [480, 880], u: [340, 760] };

export function babble(text: string, base: number, speed: number, rate = 24000): Float32Array {
  const syl: { f: [number, number]; gap: number }[] = [];
  for (const w of text.toLowerCase().split(/\s+/).filter(Boolean)) {
    const vowels = [...w.normalize("NFD")].flatMap((c) => (VOWELS[c] ? [VOWELS[c]] : []));
    const units = vowels.length ? vowels : Array.from({ length: Math.max(1, Math.round([...w].length / 2)) }, (_, i) => Object.values(VOWELS)[(w.charCodeAt(0) + i) % 5]!);
    units.forEach((f, i) => syl.push({ f, gap: i === units.length - 1 ? (/[.!?।۔؟]$/.test(w) ? 0.2 : /[,،]$/.test(w) ? 0.12 : 0.05) : 0.012 }));
  }
  const len = 0.105 / speed, total = syl.reduce((a, s) => a + len + s.gap / speed, 0.05), out = new Float32Array(Math.ceil(total * rate));
  let at = 0; const question = /[?؟]\s*$/.test(text);
  syl.forEach((s, i) => {
    const k = i / Math.max(1, syl.length - 1), f0 = base * (1 + 0.1 * Math.sin(i * 2.3) + (question ? 0.25 * k * k : -0.12 * k)), n = Math.floor(len * rate), o = Math.floor(at * rate);
    for (let j = 0; j < n; j++) {
      const t = j / rate, env = Math.sin((j / n) * Math.PI) ** 0.7; let v = 0;
      for (let h = 1; h <= 14; h++) { const f = f0 * h; v += Math.sin(2 * Math.PI * f * t) * (Math.exp(-(((f - s.f[0]) / 170) ** 2)) + 0.6 * Math.exp(-(((f - s.f[1]) / 240) ** 2)) + 0.12 / h); }
      out[o + j]! += v * env * 0.35;
    }
    at += len + s.gap / speed;
  });
  return out;
}

export const babbleProvider: TtsProvider = {
  id: "babble", label: "Babble voice", note: "Synthesised cartoon gibberish. Works offline in every language; captions carry the words.", languages: ttsLanguages.babble,
  async synthesize({ text, voice, tempo }) {
    const low = /^(am|bm)_/.test(voice.kokoroVoice);
    return { samples: babble(text, (low ? 135 : 225) * voice.pitch, voice.speed * tempo), sampleRate: 24000 };
  },
};
