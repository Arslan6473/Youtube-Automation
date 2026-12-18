import type { Pcm } from "@/engine/audio/pcm";
let ctx: AudioContext | null = null, current: AudioBufferSourceNode | null = null;
/** Plays a clip and resolves when it ends. Starting another clip stops the first. */
export async function playPcm(p: Pcm): Promise<void> {
  ctx ??= new AudioContext(); await ctx.resume(); current?.stop();
  const b = ctx.createBuffer(1, Math.max(1, p.samples.length), p.sampleRate); b.copyToChannel(p.samples as Float32Array<ArrayBuffer>, 0); const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); current = s; s.start(); await new Promise((r) => { s.onended = r; });
}
export const stopPlaying = () => current?.stop();
