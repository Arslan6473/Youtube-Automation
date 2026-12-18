// Plain module worker. The Kokoro bundle is loaded from /vendor so it never enters the app's own bundles.
let tts = null;

/** Model and voice files come from a CDN. Retry network failures instead of failing the episode. */
async function retry(fn, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries || !/fetch|network|load/i.test(String(e?.message ?? e))) throw e;
      await new Promise((r) => setTimeout(r, 1500 * 2 ** (i - 1)));
    }
  }
}

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === "load") {
      const { KokoroTTS } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ new URL("/vendor/kokoro.web.js", self.location.origin).href);
      const opts = { dtype: "q8", device: "wasm", progress_callback: (p) => { if (p.status === "progress" && /onnx$/.test(p.file ?? "")) self.postMessage({ id, progress: Math.round(p.progress) }); } };
      tts ??= await retry(() => KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", opts));
      self.postMessage({ id, ok: true });
    } else {
      const out = await retry(() => tts.generate(data.text, { voice: data.voice, speed: data.speed }));
      const samples = new Float32Array(out.audio);
      self.postMessage({ id, ok: true, samples, sampleRate: out.sampling_rate }, [samples.buffer]);
    }
  } catch (e) {
    self.postMessage({ id, error: String(e?.message ?? e) });
  }
};
