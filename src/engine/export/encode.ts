import { registerAacEncoder } from "@mediabunny/aac-encoder";
import { AudioBufferSource, BufferTarget, canEncodeAudio, canEncodeVideo, CanvasSource, Mp4OutputFormat, Output, WebMOutputFormat } from "mediabunny";
import { VIDEO } from "@/core/vocab";
import { loadFonts, needsRtlFont, renderFrame, type RenderInput } from "../renderer";

export type ExportPath = "webcodecs" | "ffmpeg";
export type Capabilities = { h264: boolean; aacNative: boolean; webm: "vp9" | "vp8" | null; path: ExportPath | null; detail: string };
const DIM = { width: VIDEO.width, height: VIDEO.height };
const VIDEO_BITRATE = 5_000_000, AUDIO_BITRATE = 160_000;

/** Asks the browser what it can really encode at 1080x1920 instead of guessing from the user agent. */
export async function detectCapabilities(): Promise<Capabilities> {
  if (typeof VideoEncoder === "undefined" || typeof OffscreenCanvas === "undefined") return { h264: false, aacNative: false, webm: null, path: null, detail: "This browser has no WebCodecs support. Use a current version of Chrome, Edge, Firefox or Safari." };
  const h264 = await canEncodeVideo("avc", { ...DIM, bitrate: VIDEO_BITRATE }), aacNative = await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: 48000, bitrate: AUDIO_BITRATE });
  const webm = (await canEncodeVideo("vp9", { ...DIM, bitrate: VIDEO_BITRATE })) ? "vp9" : (await canEncodeVideo("vp8", { ...DIM, bitrate: VIDEO_BITRATE })) ? "vp8" : null;
  if (h264) return { h264, aacNative, webm, path: "webcodecs", detail: `H.264 via WebCodecs, AAC via ${aacNative ? "WebCodecs" : "WebAssembly"}` };
  if (webm) return { h264, aacNative, webm, path: "ffmpeg", detail: `No H.264 encoder here. Encodes ${webm.toUpperCase()} first, then converts to H.264 with ffmpeg.wasm (slow)` };
  return { h264, aacNative, webm, path: null, detail: "This browser cannot encode video at 1080x1920. Use Chrome or Edge." };
}

let aacReady = false;
async function ensureAac() { if (!aacReady && !(await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: 48000, bitrate: AUDIO_BITRATE }))) registerAacEncoder(); aacReady = true; }

export type EncodeOptions = { input: RenderInput; audio: AudioBuffer; onProgress?: (fraction: number, note: string) => void; signal?: AbortSignal; forcePath?: ExportPath };

export async function encodeVideo({ input, audio, onProgress, signal, forcePath }: EncodeOptions): Promise<{ blob: Blob; path: ExportPath; thumbnail: Blob }> {
  const caps = await detectCapabilities(), route = forcePath ?? caps.path;
  if (!route) throw new Error(caps.detail);
  if (route === "ffmpeg" && !caps.webm) throw new Error("The ffmpeg fallback needs VP8 or VP9 encoding");
  const direct = route === "webcodecs";
  await loadFonts("", needsRtlFont(input));
  if (direct) await ensureAac();

  const canvas = new OffscreenCanvas(DIM.width, DIM.height), ctx = canvas.getContext("2d", { alpha: false })!;
  const output = new Output({ format: direct ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: direct ? "avc" : caps.webm!, bitrate: direct ? VIDEO_BITRATE : 8_000_000, keyFrameInterval: 2, latencyMode: "quality" });
  const sound = new AudioBufferSource({ codec: direct ? "aac" : "opus", bitrate: AUDIO_BITRATE });
  output.addVideoTrack(video, { frameRate: VIDEO.fps }); output.addAudioTrack(sound);

  const frames = Math.round(input.timeline.duration * VIDEO.fps), share = direct ? 1 : 0.35;
  let thumbnail: Blob | null = null;
  try {
    await output.start();
    await sound.add(audio); sound.close();
    const poster = Math.min(frames - 1, Math.round((input.timeline.dialogue[0]?.audioStart ?? 0.8) * VIDEO.fps) + 22);
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw new DOMException("Rendering was cancelled", "AbortError");
      renderFrame(ctx, input, i / VIDEO.fps);
      await video.add(i / VIDEO.fps, 1 / VIDEO.fps); // resolves when the encoder is ready for more
      if (i === poster) { const t = new OffscreenCanvas(360, 640); t.getContext("2d")!.drawImage(canvas, 0, 0, 360, 640); thumbnail = await t.convertToBlob({ type: "image/jpeg", quality: 0.82 }); }
      if (i % 15 === 0) { onProgress?.((i / frames) * share, `Drawing frame ${i + 1} of ${frames}`); await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(null); c.port2.postMessage(0); }); } // yields without background-tab timer throttling
    }
    video.close();
    await output.finalize();
  } catch (e) { if (output.state !== "canceled" && output.state !== "finalized") await output.cancel().catch(() => {}); throw e; }
  const bytes = output.target.buffer!;
  if (direct) { onProgress?.(1, "Encoded"); return { blob: new Blob([bytes], { type: "video/mp4" }), path: route, thumbnail: thumbnail! }; }
  const { transcodeToMp4 } = await import("./ffmpeg");
  const mp4 = await transcodeToMp4(new Uint8Array(bytes), input.timeline.duration, (f, n) => onProgress?.(share + f * (1 - share), n), signal);
  return { blob: new Blob([mp4 as Uint8Array<ArrayBuffer>], { type: "video/mp4" }), path: route, thumbnail: thumbnail! };
}
