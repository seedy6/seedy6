// A simulated tablet microphone and room, shared by the detector evaluations (tools/eval-*.mjs).
import { renderPhrase, addNoise } from './helpers.mjs';

export const SR = 48000;

// ---- Simulated microphone, room and distractions ---------------------------------------------------

function biquad(buf, b0, b1, b2, a1, a2) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    buf[i] = y;
  }
  return buf;
}
export function highpass(buf, fc, q = 0.707) {
  const w = (2 * Math.PI * fc) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  return biquad(buf, (1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - al) / a0);
}
export function peak(buf, fc, gainDb, q = 1) {
  const A = Math.pow(10, gainDb / 40), w = (2 * Math.PI * fc) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al / A;
  return biquad(buf, (1 + al * A) / a0, (-2 * c) / a0, (1 - al * A) / a0, (-2 * c) / a0, (1 - al / A) / a0);
}
/** A cheap room: a few dozen decaying echoes. */
export function reverb(buf, rt60 = 0.45, wet = 0.4, seed = 5) {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const taps = [];
  for (let i = 0; i < 70; i++) {
    const t = 0.004 + rnd() * rt60;
    taps.push({ d: Math.round(t * SR), g: (rnd() < 0.5 ? -1 : 1) * Math.pow(10, (-3 * t) / rt60) * wet * 0.35 });
  }
  const out = Float32Array.from(buf);
  for (const { d, g } of taps) for (let i = d; i < buf.length; i++) out[i] += buf[i - d] * g;
  return out;
}
/** The app's own metronome through the speaker: a short unpitched tick (see engine.js click()). */
export function clicks(buf, every = 0.6, level = 0.25) {
  let s = 77;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  for (let t = 0.2; t * SR < buf.length; t += every) {
    const start = Math.round(t * SR);
    const tick = new Float32Array(Math.round(0.03 * SR));
    for (let i = 0; i < tick.length; i++) tick[i] = rnd() * Math.exp(-i / (0.004 * SR));
    highpass(tick, 1800); highpass(tick, 1800);
    for (let i = 0; i < tick.length && start + i < buf.length; i++) buf[start + i] += level * tick[i];
  }
  return buf;
}
/** Something like a voice: a buzzing pitch that wanders, shaped by vowel-like resonances, in bursts. */
export function talking(buf, level = 0.06, seed = 11) {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const voice = new Float32Array(buf.length);
  let phase = 0, f0 = 130, target = 130, env = 0, on = true, until = 0;
  for (let i = 0; i < buf.length; i++) {
    if (i >= until) { on = rnd() < 0.7; until = i + (0.15 + rnd() * 0.35) * SR; target = 100 + rnd() * 120; }
    f0 += (target - f0) * 0.0002;
    env += ((on ? 1 : 0) - env) * 0.001;
    phase += f0 / SR;
    if (phase > 1) phase -= 1;
    voice[i] = (phase < 0.12 ? 1 : -0.14) * env; // glottal-ish pulse train
  }
  peak(voice, 600, 14, 3); peak(voice, 1300, 12, 4); peak(voice, 2600, 8, 5); highpass(voice, 90);
  let max = 0;
  for (const v of voice) if (Math.abs(v) > max) max = Math.abs(v);
  for (let i = 0; i < buf.length; i++) buf[i] += (voice[i] / max) * level;
  return buf;
}
/** A plain electric-piano-like tone, for keyboards that are not set to a grand piano sound. */
export function epianoKey(midi, seconds, gain = 1) {
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const e = Math.min(1, t / 0.004) * Math.exp(-t * 2.2);
    out[i] = gain * 0.5 * e * (Math.sin(2 * Math.PI * f * t + 1.4 * Math.exp(-t * 6) * Math.sin(2 * Math.PI * f * 4 * t)) + 0.25 * Math.sin(2 * Math.PI * 2 * f * t) * Math.exp(-t * 3));
  }
  return out;
}

export function throughChannel(dry, c, seed, withDistractions = true) {
  let buf = Float32Array.from(dry, (v) => v * (c.gain ?? 1));
  if (c.room) buf = reverb(buf, c.room, c.wet ?? 0.4);
  if (withDistractions && c.clicks) clicks(buf);
  if (withDistractions && c.talk) talking(buf, c.talk);
  if (c.mic) { highpass(buf, 220); peak(buf, 3200, 7, 1.2); peak(buf, 900, -4, 1.5); }
  addNoise(buf, c.noise ?? 0.002, SR, seed);
  return buf;
}

export function phrase(set, notes, c) {
  if (!c.epiano) return renderPhrase(set, notes, SR);
  const len = Math.max(...notes.map((n) => n.t + n.d)) + 0.6;
  const out = new Float32Array(Math.ceil(len * SR));
  for (const n of notes) {
    const k = epianoKey(n.midi, n.d + 0.25, n.gain ?? 1);
    const start = Math.round(n.t * SR), fade = Math.round(n.d * SR);
    for (let i = 0; i < k.length && start + i < out.length; i++) out[start + i] += k[i] * (i > fade ? Math.max(0, 1 - (i - fade) / (0.12 * SR)) : 1);
  }
  return out;
}

