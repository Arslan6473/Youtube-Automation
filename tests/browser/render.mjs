// Real export test: renders complete episodes in a real browser and checks the files with ffprobe and ffmpeg.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { CHROME, openHarness, root } from "./lib.mjs";

const args = process.argv.slice(2), only = args.find((a) => a.startsWith("--only="))?.slice(7);
const out = `${root}/tests/output`; mkdirSync(out, { recursive: true });
const CASES = [
  { name: "chrome-babble", provider: "babble", seed: 0, path: "webcodecs", browser: CHROME },
  { name: "chrome-kokoro", provider: "kokoro", seed: 1, path: "webcodecs", browser: CHROME },
  // Forces the route used by browsers without an H.264 encoder: VP9/Opus WebM, then ffmpeg.wasm to H.264/AAC.
  { name: "ffmpeg-fallback", provider: "babble", seed: 2, path: "ffmpeg", force: "ffmpeg", browser: CHROME },
].filter((c) => !only || c.name === only);

// Urdu captions: Nastaliq is loaded and draws the caption (not tofu boxes from a fallback font), right to left.
if ((!only || only === "urdu-captions") && CHROME) {
  const h = await openHarness();
  try {
    const r = await h.page.evaluate(() => window.api.urdu()); writeFileSync(`${out}/urdu-captions.png`, Buffer.from(r.png.split(",")[1], "base64"));
    assert.ok(r.fontReady, "Noto Nastaliq Urdu did not load"); assert.ok(r.captionPixels > 4000, `the Urdu caption drew only ${r.captionPixels} pixels`);
    assert.equal(r.twoLines, 2, "the long Urdu caption should break into two lines"); assert.ok(r.captionBottom > 1400 && r.captionBottom <= r.safeBottom, `a two-line Urdu caption reaches y=${r.captionBottom}, below the safe limit ${r.safeBottom}`);
    assert.ok(Math.abs(r.nastaliqWidth - r.fallbackWidth) > 20, `Nastaliq and a fallback font measure the same (${r.nastaliqWidth}), so Nastaliq is not drawing`);
    console.log(`\nurdu-captions:\n  PASS "${r.text}" at ${r.at.toFixed(1)}s: ${r.captionPixels} caption pixels, two-line caption bottom y=${r.captionBottom} (limit ${r.safeBottom}), see tests/output/urdu-captions.png`);
  } finally { await h.close(); }
}

// Tech motion graphics: contact sheets and full frames to look at, plus a fingerprint of comedy frames.
if (only === "tech-frames" && CHROME) {
  const h = await openHarness();
  const save = (name, url) => { writeFileSync(`${out}/${name}`, Buffer.from(url.split(",")[1], "base64")); return `tests/output/${name}`; };
  try {
    for (const lang of ["en", "ur"]) {
      const r = await h.page.evaluate((l) => window.api.tech(l), lang);
      assert.equal(r.rtlFont, lang === "ur", "the Urdu font is loaded exactly when the graphics have Urdu text");
      console.log(`tech ${lang}: ${save(`tech-${lang}-sheet.png`, r.sheet)} (${r.scenes.join(", ")})`);
      r.full.forEach((u, i) => console.log("  ", save(`tech-${lang}-${i + 1}-${r.scenes[i]}.png`, u)));
    }
    const e = await h.page.evaluate(() => window.api.techEdge());
    console.log(`tech edge cases: ${save("tech-edge-sheet.png", e.sheet)}`); [1, 2, 8, 9].forEach((i) => save(`tech-edge-${i + 1}.png`, e.full[i])); // long Urdu steps, Urdu cycles, Urdu stat without a number, full size
    const c = await h.page.evaluate(() => window.api.comedyHash());
    console.log(`comedy frames fingerprint: ${c.hash} (${save("tech-comedy-check.png", c.png)})`);
  } finally { await h.close(); }
}

for (const c of CASES) {
  if (!c.browser) { console.log(`\n${c.name}: SKIPPED, browser not installed`); continue; }
  const h = await openHarness({ executablePath: c.browser });
  try {
    console.log(`\n${c.name}:`, (await h.page.evaluate(() => window.api.caps())).detail);
    h.page.setDefaultTimeout(0);
    const r = await h.page.evaluate(([s, p, f]) => window.api.produce(s, p, f), [c.seed, c.provider, c.force]);
    const file = `${out}/${c.name}.mp4`; writeFileSync(file, Buffer.from(r.base64, "base64"));
    const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]));
    const v = probe.streams.find((s) => s.codec_type === "video"), a = probe.streams.find((s) => s.codec_type === "audio");
    assert.equal(r.path, c.path);
    assert.equal(v.codec_name, "h264"); assert.equal(a.codec_name, "aac"); assert.match(probe.format.format_name, /mp4/);
    assert.deepEqual([v.width, v.height], [1080, 1920]);
    // 8-bit 4:2:0. Chrome emits full range, which is fine only when it is tagged as such.
    assert.ok(v.pix_fmt === "yuv420p" || (v.pix_fmt === "yuvj420p" && v.color_range === "pc" && v.color_space === "bt709"), `pixel format ${v.pix_fmt} ${v.color_range}`); assert.equal(v.r_frame_rate, "30/1");
    const d = Number(probe.format.duration); assert.ok(d >= 30 && d <= 60.1, `duration ${d}`);
    assert.ok(Math.abs(Number(v.duration) - Number(a.duration)) < 0.35, `A/V drift ${v.duration} ${a.duration}`);
    // Decode every frame: proves the stream is intact, and that the picture is neither black nor frozen.
    const dec = spawnSync("ffmpeg", ["-v", "info", "-i", file, "-vf", "blackdetect=d=0.5:pix_th=0.05,freezedetect=n=0.0005:d=2", "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" });
    assert.equal(dec.status, 0); assert.doesNotMatch(dec.stderr, /black_start|freeze_start|Error while decoding/);
    const mean = Number(/mean_volume: (-?[\d.]+)/.exec(dec.stderr)[1]); assert.ok(mean > -32 && mean < -8, `mean volume ${mean} dB`);
    // With music playing under everything, speech must still be clearly louder than a pause between lines.
    const rms = (from, to) => Number(/mean_volume: (-?[\d.]+)/.exec(spawnSync("ffmpeg", ["-ss", String(from), "-t", String(to - from), "-i", file, "-vn", "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" }).stderr)[1]);
    const line = r.dialogue[1], tail = rms(r.duration - 0.5, r.duration); assert.ok(rms(line.start, line.end) > tail, "speech is where the timeline says it is");
    console.log(`  PASS ${d.toFixed(1)}s, ${(r.report.sizeBytes / 1048576).toFixed(1)} MB, ${v.profile}, mean ${mean} dB, rendered in ${(r.ms / 1000).toFixed(0)}s via ${r.path}`);
  } finally { await h.close(); }
}
