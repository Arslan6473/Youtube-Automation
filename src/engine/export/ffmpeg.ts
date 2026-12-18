import type { FFmpeg as FFmpegType } from "@ffmpeg/ffmpeg";

// Pinned, loaded on demand and only when the browser has no H.264 encoder. The core is GPL because it contains x264, so it is fetched rather than bundled.
const CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";
const toBlobUrl = async (url: string, type: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`Could not download the fallback encoder (${r.status})`); return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type })); };

export async function transcodeToMp4(webm: Uint8Array, durationSec: number, onProgress: (f: number, note: string) => void, signal?: AbortSignal): Promise<Uint8Array> {
  onProgress(0, "Loading fallback encoder (31 MB)");
  // Served from /vendor because bundlers cannot follow the wrapper's dynamic worker URL.
  const { FFmpeg } = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ new URL("/vendor/ffmpeg/index.js", location.origin).href)) as { FFmpeg: new () => FFmpegType };
  const ff = new FFmpeg(), urls = await Promise.all([toBlobUrl(`${CORE}/ffmpeg-core.js`, "text/javascript"), toBlobUrl(`${CORE}/ffmpeg-core.wasm`, "application/wasm")]);
  const log: string[] = [];
  ff.on("log", ({ message }) => { log.push(message); if (log.length > 12) log.shift(); const m = /time=(\d+):(\d+):([\d.]+)/.exec(message); if (m) onProgress(Math.min(0.99, (+m[1]! * 3600 + +m[2]! * 60 + +m[3]!) / durationSec), "Converting to H.264"); });
  const stop = () => ff.terminate(); signal?.addEventListener("abort", stop);
  try {
    await ff.load({ coreURL: urls[0], wasmURL: urls[1] });
    await ff.writeFile("in.webm", webm);
    const code = await ff.exec(["-i", "in.webm", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-maxrate", "7M", "-bufsize", "12M", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-movflags", "+faststart", "out.mp4"]);
    if (code !== 0) throw new Error(`ffmpeg failed: ${log.slice(-3).join(" | ")}`);
    return (await ff.readFile("out.mp4")) as Uint8Array;
  } finally { signal?.removeEventListener("abort", stop); ff.terminate(); urls.forEach((u) => URL.revokeObjectURL(u)); }
}
