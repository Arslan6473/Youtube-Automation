import { ALL_FORMATS, Input, type Source } from "mediabunny";
import { VIDEO } from "./vocab";

export type VideoReport = {
  ok: boolean; problems: string[]; container: string; videoCodec: string | null; audioCodec: string | null;
  width: number; height: number; fps: number; durationSec: number; audioSec: number; sizeBytes: number; sampleRate: number; channels: number;
};
/** Supabase Free rejects objects above 50 MB. */
export const MAX_VIDEO_BYTES = 49 * 1024 * 1024;

/** Demuxes the finished file and reports what is really inside it. Runs in the browser and again on the server. */
export async function validateVideo(source: Source, sizeBytes: number, range: { min: number; max: number } = { min: VIDEO.minSec, max: VIDEO.maxSec }): Promise<VideoReport> {
  const r: VideoReport = { ok: false, problems: [], container: "unknown", videoCodec: null, audioCodec: null, width: 0, height: 0, fps: 0, durationSec: 0, audioSec: 0, sizeBytes, sampleRate: 0, channels: 0 };
  const input = new Input({ source, formats: ALL_FORMATS });
  try {
    r.container = (await input.getFormat()).name;
    const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
    if (v) {
      const stats = await v.computePacketStats();
      r.videoCodec = await v.getCodec(); r.width = await v.getDisplayWidth(); r.height = await v.getDisplayHeight(); r.durationSec = await v.computeDuration(); r.fps = Math.round(stats.averagePacketRate * 100) / 100;
    }
    if (a) { r.audioCodec = await a.getCodec(); r.audioSec = await a.computeDuration(); r.sampleRate = await a.getSampleRate(); r.channels = await a.getNumberOfChannels(); }
  } catch (e) {
    r.problems.push(`The file could not be read: ${(e as Error).message}`);
    return r;
  } finally { input.dispose(); }

  const need = (ok: boolean, m: string) => { if (!ok) r.problems.push(m); };
  need(r.container === "MP4", `Container is ${r.container}, expected MP4`);
  need(r.videoCodec === "avc", `Video codec is ${r.videoCodec ?? "missing"}, expected H.264`);
  need(r.audioCodec === "aac", `Audio codec is ${r.audioCodec ?? "missing"}, expected AAC`);
  need(r.width === VIDEO.width && r.height === VIDEO.height, `Resolution is ${r.width}x${r.height}, expected ${VIDEO.width}x${VIDEO.height}`);
  need(r.durationSec >= range.min - 0.1 && r.durationSec <= range.max + 0.1, `Duration is ${r.durationSec.toFixed(1)}s, expected ${range.min} to ${range.max}s`);
  need(!r.audioCodec || Math.abs(r.durationSec - r.audioSec) < 0.35, `Audio (${r.audioSec.toFixed(2)}s) and video (${r.durationSec.toFixed(2)}s) lengths differ`);
  need(r.fps >= 24, `Frame rate is ${r.fps}, expected about ${VIDEO.fps}`);
  need(sizeBytes > 100_000, "The file is suspiciously small");
  need(sizeBytes <= MAX_VIDEO_BYTES, `File is ${(sizeBytes / 1048576).toFixed(1)} MB, above the 49 MB storage limit`);
  r.ok = r.problems.length === 0;
  return r;
}
