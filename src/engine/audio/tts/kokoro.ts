import { ttsLanguages } from "@/core/tts-languages";
import { repitch, type Pcm } from "../pcm";
import { TtsError, type TtsProvider } from "./types";

/** Kokoro-82M (Apache-2.0) running inside a Web Worker. No key and no quota; the 92 MB model is cached by the browser. */
type Reply = { id: number; ok?: boolean; progress?: number; error?: string; samples?: Float32Array; sampleRate?: number };
let worker: Worker | null = null, ready: Promise<void> | null = null, seq = 0;
const waiting = new Map<number, { ok: (r: Reply) => void; fail: (e: Error) => void; progress?: (n: number) => void }>();

/** `timeoutMs` counts from the last sign of progress, so a slow download is not mistaken for a stuck one. */
function call(msg: Record<string, unknown>, timeoutMs: number, progress?: (n: number) => void): Promise<Reply> {
  if (!worker) {
    worker = new Worker("/vendor/kokoro.worker.js", { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => { const w = waiting.get(data.id); if (!w) return; if (data.progress !== undefined) return w.progress?.(data.progress); waiting.delete(data.id); if (data.error) w.fail(new TtsError(`Kokoro: ${data.error}`)); else w.ok(data); };
    worker.onerror = (e) => { const err = new TtsError(`Kokoro worker crashed: ${e.message || "could not load"}`); for (const w of waiting.values()) w.fail(err); waiting.clear(); worker?.terminate(); worker = null; ready = null; };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { waiting.delete(id); reject(new TtsError("Kokoro stopped responding. Check your connection and try again.")); }, timeoutMs); };
    arm();
    waiting.set(id, { ok: (r) => { clearTimeout(timer); resolve(r); }, fail: (e) => { clearTimeout(timer); reject(e); }, progress: (n) => { arm(); progress?.(n); } });
    worker!.postMessage({ ...msg, id });
  });
}

export const kokoroProvider: TtsProvider = {
  id: "kokoro", label: "Kokoro (in browser)", note: "Open-source neural voices, free and unlimited. English only; Roman Urdu is read with an English accent.", languages: ttsLanguages.kokoro,
  prepare(onProgress) {
    return (ready ??= call({ type: "load" }, 180_000, (n) => onProgress(`Downloading voice model ${n}%`)).then(() => undefined).catch((e) => { ready = null; throw e; }));
  },
  async synthesize({ text, voice, tempo }): Promise<Pcm> {
    await this.prepare!(() => {});
    // Speak slower by the pitch factor, then resample up: higher voice, same length.
    const r = await call({ type: "speak", text, voice: voice.kokoroVoice, speed: Math.min(2, Math.max(0.5, (voice.speed * tempo) / voice.pitch)) }, 180_000);
    if (!r.samples?.length) throw new TtsError("Kokoro returned no audio");
    return repitch({ samples: r.samples, sampleRate: r.sampleRate! }, voice.pitch);
  },
};
