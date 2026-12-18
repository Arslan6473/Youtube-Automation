import type { MusicMood, Sfx } from "@/core/vocab";

/**
 * Every effect and music bed is synthesised from scratch in code. There are no samples, so there is
 * nothing to license and nothing for Content ID to match.
 */
function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e6) / 1e6; }; }

type Wave = "sine" | "square" | "saw" | "tri";
const wave = (w: Wave, ph: number) => { const x = ph - Math.floor(ph); return w === "sine" ? Math.sin(x * 2 * Math.PI) : w === "square" ? (x < 0.5 ? 0.6 : -0.6) : w === "saw" ? (2 * x - 1) * 0.6 : 4 * Math.abs(x - 0.5) - 1; };

class Track {
  data: Float32Array;
  constructor(public sec: number, public rate: number) { this.data = new Float32Array(Math.ceil(sec * rate)); }
  tone(at: number, dur: number, f0: number, f1: number, vol: number, w: Wave = "sine", attack = 0.005, vibrato = 0) {
    const a = Math.floor(at * this.rate), n = Math.floor(dur * this.rate); let ph = 0;
    for (let i = 0; i < n && a + i < this.data.length; i++) {
      const k = i / n, t = i / this.rate;
      ph += (f0 * Math.pow(f1 / f0, k) * (1 + vibrato * Math.sin(t * 38))) / this.rate;
      this.data[a + i]! += wave(w, ph) * vol * Math.min(1, t / attack) * Math.pow(1 - k, 1.4);
    }
    return this;
  }
  noise(at: number, dur: number, vol: number, lowpass: number, rand: () => number, shape: "decay" | "swell" = "decay") {
    const a = Math.floor(at * this.rate), n = Math.floor(dur * this.rate); let y = 0;
    for (let i = 0; i < n && a + i < this.data.length; i++) { const k = i / n; y += ((rand() * 2 - 1) - y) * lowpass; this.data[a + i]! += y * vol * (shape === "decay" ? Math.pow(1 - k, 2.2) : Math.sin(k * Math.PI)); }
    return this;
  }
}

export function synthSfx(id: Sfx, rate = 48000): Float32Array {
  const r = rng(id.length * 7919 + id.charCodeAt(0));
  const T = (s: number) => new Track(s, rate);
  switch (id) {
    case "pop": return T(0.16).tone(0, 0.11, 380, 1250, 0.7).data;
    case "boing": return T(0.7).tone(0, 0.65, 170, 420, 0.6, "tri", 0.004, 0.22).data;
    case "whoosh": return T(0.45).noise(0, 0.42, 1.3, 0.12, r, "swell").data;
    case "thud": return T(0.4).tone(0, 0.32, 130, 42, 0.95).noise(0, 0.09, 0.9, 0.2, r).data;
    case "crash": { const t = T(1.2).noise(0, 1.1, 0.8, 0.75, r).noise(0.05, 0.4, 0.6, 0.35, r); for (let i = 0; i < 7; i++) t.tone(0.03 + i * 0.07 * r(), 0.35, 1800 + r() * 2600, 1500 + r() * 1800, 0.12, "tri"); return t.data; }
    case "ding": return T(0.9).tone(0, 0.85, 1568, 1568, 0.45).tone(0, 0.5, 3136, 3136, 0.16).data;
    case "buzzer": return T(0.65).tone(0, 0.6, 118, 112, 0.6, "square").tone(0, 0.6, 121, 115, 0.5, "saw").data;
    case "drumroll": { const t = T(1.2); for (let i = 0; i < 30; i++) t.noise(i * 0.034, 0.05, 0.25 + i * 0.02, 0.45, r); return t.noise(1.03, 0.17, 1, 0.8, r).data; }
    case "rimshot": return T(1).noise(0, 0.07, 1, 0.5, r).tone(0, 0.1, 210, 150, 0.6).noise(0.16, 0.07, 1, 0.5, r).tone(0.16, 0.1, 260, 180, 0.6).noise(0.36, 0.6, 0.6, 0.92, r).data;
    case "slide_whistle": return T(0.85).tone(0, 0.8, 1500, 360, 0.5, "sine", 0.02, 0.02).data;
    case "sad_trombone": { const t = T(2.1); [[233, 0], [220, 0.36], [208, 0.72]].forEach(([f, a]) => t.tone(a!, 0.34, f!, f! * 0.98, 0.5, "saw", 0.03)); return t.tone(1.08, 0.95, 196, 176, 0.6, "saw", 0.03, 0.045).data; }
    case "record_scratch": return T(0.42).noise(0, 0.12, 1.1, 0.5, r, "swell").tone(0, 0.13, 320, 1500, 0.3, "saw").noise(0.15, 0.22, 1.1, 0.35, r, "swell").tone(0.15, 0.22, 1300, 180, 0.3, "saw").data;
    case "gasp_sting": { const t = T(1.2); [220, 311, 440, 622].forEach((f) => t.tone(0, 1.1, f, f, 0.22, "saw", 0.01, 0.012)); return t.data; }
    case "tada": { const t = T(1.2); [392, 494, 587].forEach((f) => t.tone(0, 0.14, f, f, 0.22, "saw")); [523, 659, 784, 1047].forEach((f) => t.tone(0.17, 0.95, f, f, 0.2, "saw", 0.01, 0.008)); return t.data; }
    case "phone_ring": { const t = T(1.1); for (const a of [0, 0.5]) for (let i = 0; i < 9; i++) t.tone(a + i * 0.04, 0.05, i % 2 ? 1320 : 1060, i % 2 ? 1320 : 1060, 0.35, "square"); return t.data; }
    case "splat": return T(0.5).noise(0, 0.3, 1.5, 0.16, r).tone(0, 0.2, 420, 70, 0.6).data;
  }
}

type Style = { bpm: number; root: number; scale: number[]; chords: number[]; lead: Wave; swing: number; density: number; drums: boolean; gain: number };
const MOODS: Record<MusicMood, Style> = {
  bouncy: { bpm: 126, root: 48, scale: [0, 2, 4, 5, 7, 9, 11], chords: [0, 3, 4, 0], lead: "tri", swing: 0.14, density: 0.6, drums: true, gain: 1 },
  sneaky: { bpm: 104, root: 45, scale: [0, 2, 3, 5, 7, 8, 11], chords: [0, 0, 3, 4], lead: "square", swing: 0.2, density: 0.42, drums: true, gain: 0.8 },
  dramatic: { bpm: 92, root: 43, scale: [0, 2, 3, 5, 7, 8, 10], chords: [0, 5, 3, 4], lead: "saw", swing: 0, density: 0.35, drums: true, gain: 0.75 },
  chill: { bpm: 88, root: 50, scale: [0, 2, 4, 7, 9], chords: [0, 2, 3, 1], lead: "sine", swing: 0.12, density: 0.4, drums: false, gain: 1.1 },
  heroic: { bpm: 120, root: 46, scale: [0, 2, 4, 5, 7, 9, 10], chords: [0, 4, 3, 0], lead: "saw", swing: 0, density: 0.5, drums: true, gain: 0.75 },
  desi_groove: { bpm: 108, root: 50, scale: [0, 1, 4, 5, 7, 8, 10], chords: [0, 1, 0, 6], lead: "tri", swing: 0.08, density: 0.62, drums: true, gain: 0.95 },
};

/** Composes a seeded music bed. The same seed always gives the same tune; a new episode gets a new one. */
export function synthMusic(mood: MusicMood, sec: number, seed: number, rate = 48000): Float32Array {
  const m = MOODS[mood], r = rng(seed * 2654435761 + 17), t = new Track(sec, rate), beat = 60 / m.bpm, bars = Math.ceil(sec / (beat * 4));
  const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12), L = m.scale.length;
  const note = (deg: number, oct: number) => midi(m.root + oct * 12 + Math.floor(deg / L) * 12 + m.scale[((deg % L) + L) % L]!);
  // Two one-bar motifs arranged A A B A keep the tune memorable rather than random.
  const motif = () => { let d = Math.floor(r() * 4) + 2; return Array.from({ length: 8 }, (_, i) => { d += Math.floor(r() * 5) - 2; d = Math.max(0, Math.min(9, d)); return i === 0 || r() < m.density ? d : null; }); };
  const A = motif(), Bm = motif();
  for (let b = 0; b < bars; b++) {
    const at = b * beat * 4, ch = m.chords[b % m.chords.length]!, mel = b % 4 === 2 ? Bm : A;
    for (let i = 0; i < 4; i++) t.tone(at + i * beat, beat * 0.8, note(ch + (i % 2 ? 4 : 0), 0), note(ch + (i % 2 ? 4 : 0), 0), 0.34, "tri");
    for (let i = 0; i < 4; i++) for (const d of [0, 2, 4]) t.tone(at + (i + 0.5) * beat, beat * 0.3, note(ch + d, 1), note(ch + d, 1), 0.085, m.lead === "sine" ? "sine" : "tri");
    mel.forEach((d, i) => { if (d !== null) t.tone(at + (i / 2 + (i % 2 ? m.swing : 0)) * beat, beat * 0.46, note(ch + d, 2), note(ch + d, 2), m.lead === "saw" || m.lead === "square" ? 0.1 : 0.17, m.lead, 0.008, 0.004); });
    if (m.drums) for (let i = 0; i < 4; i++) {
      if (mood === "desi_groove") { // a keherwa-style hand-drum pattern
        t.tone(at + i * beat, 0.2, i % 2 ? 190 : 105, i % 2 ? 150 : 62, 0.5); t.tone(at + (i + 0.5) * beat, 0.07, 420, 360, 0.3); if (i % 2) t.tone(at + (i + 0.75) * beat, 0.06, 470, 390, 0.24);
      } else { if (i % 2 === 0) t.tone(at + i * beat, 0.16, 120, 46, 0.5); else t.noise(at + i * beat, 0.11, 0.26, 0.6, r); t.noise(at + (i + 0.5) * beat, 0.035, 0.12, 0.95, r); }
    }
  }
  for (let i = 0; i < t.data.length; i++) t.data[i] = Math.tanh(t.data[i]! * m.gain);
  return t.data;
}
