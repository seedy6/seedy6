// A harder test of the microphone detector: the same piano recordings, but heard the way a tablet
// hears them — a small microphone with no bass, a room with echo, a metronome clicking, someone
// talking, and the app's own speaker playing the other hand.
//
//   KEYGLOW_PCM=<dir of 48 kHz .f32 samples> node tools/eval-realworld.mjs [--adapt] [--only <name>]
//
// Each row is one condition; columns are recall / precision without calibration and with it
// (calibration is recorded through the same simulated microphone and room, as it would be in real life).

import { SpectrumAnalyzer } from '../app/src/main/assets/web/js/audio/dsp.js';
import { NoteTracker, buildTemplates, KeyRecorder, NoiseRecorder } from '../app/src/main/assets/web/js/audio/tracker.js';
import bundled from '../app/src/main/assets/web/js/audio/piano-templates.js';
import { loadSampleSet, renderPhrase, renderKey, addNoise } from '../tests/helpers.mjs';

const SR = 48000;
const HOP = 720;
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const adapt = args.includes('--adapt');
const set = loadSampleSet(process.env.KEYGLOW_PCM);
const TUNE = process.env.TUNE ? JSON.parse(process.env.TUNE) : {};
const an = new SpectrumAnalyzer(SR);
const range = [36, 96];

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
function highpass(buf, fc, q = 0.707) {
  const w = (2 * Math.PI * fc) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  return biquad(buf, (1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - al) / a0);
}
function peak(buf, fc, gainDb, q = 1) {
  const A = Math.pow(10, gainDb / 40), w = (2 * Math.PI * fc) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al / A;
  return biquad(buf, (1 + al * A) / a0, (-2 * c) / a0, (1 - al * A) / a0, (-2 * c) / a0, (1 - al / A) / a0);
}
/** A cheap room: a few dozen decaying echoes. */
function reverb(buf, rt60 = 0.45, wet = 0.4, seed = 5) {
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
function clicks(buf, every = 0.6, level = 0.25) {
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
function talking(buf, level = 0.06, seed = 11) {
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
function epianoKey(midi, seconds, gain = 1) {
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const e = Math.min(1, t / 0.004) * Math.exp(-t * 2.2);
    out[i] = gain * 0.5 * e * (Math.sin(2 * Math.PI * f * t + 1.4 * Math.exp(-t * 6) * Math.sin(2 * Math.PI * f * 4 * t)) + 0.25 * Math.sin(2 * Math.PI * 2 * f * t) * Math.exp(-t * 3));
  }
  return out;
}

const CONDITIONS = {
  'ideal (as before)': { mic: false },
  'tablet microphone': { mic: true },
  'tablet mic + echoey room': { mic: true, room: 0.45 },
  'very echoey room': { mic: true, room: 0.9, wet: 0.6 },
  '+ metronome clicking': { mic: true, room: 0.45, clicks: true },
  '+ someone talking': { mic: true, room: 0.45, talk: 0.05 },
  'noisy room (fan, hum)': { mic: true, room: 0.45, noise: 0.012 },
  'quiet playing': { mic: true, room: 0.45, gain: 0.2 },
  'electric piano sound': { mic: true, room: 0.45, epiano: true },
};

function throughChannel(dry, c, seed, withDistractions = true) {
  let buf = Float32Array.from(dry, (v) => v * (c.gain ?? 1));
  if (c.room) buf = reverb(buf, c.room, c.wet ?? 0.4);
  if (withDistractions && c.clicks) clicks(buf);
  if (withDistractions && c.talk) talking(buf, c.talk);
  if (c.mic) { highpass(buf, 220); peak(buf, 3200, 7, 1.2); peak(buf, 900, -4, 1.5); }
  addNoise(buf, c.noise ?? 0.002, SR, seed);
  return buf;
}

function phrase(notes, c) {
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

// ---- Trackers ---------------------------------------------------------------------------------------

function calibrate(c) {
  const quiet = throughChannel(new Float32Array(SR * 2), c, 99, false);
  const nr = new NoiseRecorder(an);
  for (let e = an.n; e < quiet.length; e += HOP) nr.feed(quiet, e - an.n);
  const noise = nr.result();
  const measured = {};
  for (let m = range[0]; m <= range[1]; m++) {
    if (![0, 3, 6, 9].includes(m % 12)) continue; // quick calibration: every third key
    const dry = new Float32Array(Math.round(SR * 1.3));
    const key = c.epiano ? epianoKey(m, 1.0, 0.8) : renderKey(set, m, SR, 1.0, 0.8);
    dry.set(key, Math.round(0.1 * SR));
    const buf = throughChannel(dry, c, m, false);
    const rec = new KeyRecorder(an, noise.level);
    rec.noise = noise.spectrum;
    for (let e = an.n; e < buf.length; e += HOP) if (rec.feed(buf, e / SR, e - an.n) === 'done') break;
    if (rec.frames >= 3) measured[m] = rec.template();
  }
  return { measured, noise };
}

const warmed = new Map();
function makeTracker(cal, c) {
  let templates = buildTemplates(an, { measured: cal ? cal.measured : {}, bundled });
  const opts = () => ({ analyzer: an, range, templates, calibrated: !!cal, noise: cal ? cal.noise.template : null, noiseLevel: cal ? cal.noise.level : 0, noiseSpectrum: cal ? cal.noise.spectrum : null, tuning: { ...(adapt ? { adapt: true } : {}), ...TUNE } });
  if (!adapt || !c) return new NoteTracker(opts());
  // A few minutes of ordinary lessons first: scales, one note at a time. Done once per condition.
  const key = (cal ? 'c' : 'u') + JSON.stringify(c);
  if (!warmed.has(key)) {
    const tr = new NoteTracker(opts());
    const warm = [];
    let t = 0;
    for (const root of [48, 60, 72, 55, 65]) for (const st of [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0]) { warm.push({ midi: root + st, t, d: 0.5, gain: 0.6 }); t += 0.6; }
    const s = run(tr, c, warm, [], true, 21);
    const learned = {};
    tr.keys.forEach((m, k) => { learned[m] = Float32Array.from(tr.decomposer.W[k]); });
    warmed.set(key, { learned, hit: s.hit, total: s.total });
    console.log(`    (warm-up lesson: ${s.hit}/${s.total} notes heard, ${tr.learnCount || 0} keys refined)`);
  }
  templates = { ...templates, ...warmed.get(key).learned };
  return new NoteTracker(opts());
}

function score(truth, events, tol = 0.14) {
  const ons = events.filter((e) => e.type === 'on');
  const used = new Set();
  let hit = 0;
  for (const n of truth) {
    const i = ons.findIndex((e, j) => !used.has(j) && e.midi === n.midi && e.time >= n.t - 0.02 && e.time <= n.t + tol + an.n / SR);
    if (i >= 0) { used.add(i); hit++; }
  }
  return { hit, total: truth.length, found: ons.length };
}

/** Runs one piece. `auto` notes are what the app plays itself through the speaker. */
function run(tracker, c, user, auto = [], lesson = false, seed = 7) {
  const lead = 1.2;
  const u = user.map((n) => ({ ...n, t: n.t + lead }));
  const a = auto.map((n) => ({ ...n, t: n.t + lead, gain: (n.gain ?? 1) * 0.8 }));
  const buf = throughChannel(phrase([...u, ...a], c), c, seed);
  const events = [];
  for (let end = an.n; end <= buf.length; end += HOP) {
    const t = end / SR;
    for (const n of a) if (n.t <= t + 0.1 && n.t + n.d + 0.3 > t) tracker.suppress(n.midi, n.t + n.d + 0.3);
    if (!lesson) tracker.setExpected(null);
    if (lesson) tracker.setExpected(u.filter((x) => x.t - 0.4 < t && x.t + x.d > t).map((x) => x.midi));
    events.push(...tracker.process(buf, t, end - an.n));
  }
  if (process.env.DBG) {
    const ons = events.filter((e) => e.type === 'on' && !u.some((n) => n.midi === e.midi && e.time >= n.t - 0.02 && e.time < n.t + 0.25));
    const groups = [];
    for (const e of ons) { const g = groups[groups.length - 1]; if (g && e.time - g[0].time < 0.05) g.push(e); else groups.push([e]); }
    console.log('    extras:', groups.slice(0, 14).map((g) => g.map((e) => e.midi).join('+') + '@' + g[0].time.toFixed(1)).join('  '));
  }
  return score(u, events);
}

// ---- Pieces ------------------------------------------------------------------------------------------

const rng = (seed) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const r = rng(3);
const melody = [60, 60, 67, 67, 69, 69, 67, 65, 65, 64, 64, 62, 62, 60, 72, 71, 69, 67, 65, 64, 62, 60].map((m, i) => ({ midi: m, t: i * 0.42, d: 0.38, gain: 0.6 }));
const scale = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 77, 76, 74, 72, 71, 69, 67, 65, 64, 62, 60].map((m, i) => ({ midi: m, t: i * 0.22, d: 0.2, gain: 0.6 }));
const triads = [];
for (let i = 0, t = 0; i < 16; i++, t += 1.0) { const root = 48 + Math.floor(r() * 24); for (const iv of [0, r() < 0.5 ? 4 : 3, 7]) triads.push({ midi: root + iv, t, d: 0.8, gain: 0.5 }); }
const rh = [], lh = [];
for (let i = 0; i < 24; i++) {
  rh.push({ midi: [64, 62, 60, 62, 64, 64, 64, 67][i % 8], t: i * 0.5, d: 0.45, gain: 0.6 });
  if (i % 4 === 0) lh.push({ midi: [48, 43, 45, 41, 48, 43][(i / 4) % 6], t: i * 0.5, d: 1.9, gain: 0.5 });
}
const lowHigh = [36, 40, 43, 45, 84, 88, 91, 96, 38, 41, 47, 86, 89, 93].map((m, i) => ({ midi: m, t: i * 0.6, d: 0.5, gain: 0.6 }));

const TESTS = [
  ['melody', (tr, c) => run(tr, c, melody)],
  ['fast scale', (tr, c) => run(tr, c, scale)],
  ['chords', (tr, c) => run(tr, c, triads)],
  ['both hands', (tr, c) => run(tr, c, [...rh, ...lh])],
  ['far ends of the keyboard', (tr, c) => run(tr, c, lowHigh)],
  ['lesson: melody', (tr, c) => run(tr, c, melody, [], true)],
  ['lesson: chords', (tr, c) => run(tr, c, triads, [], true)],
  ['lesson: app plays left hand', (tr, c) => run(tr, c, rh, lh, true)],
];

const pct = (a, b) => (b ? Math.round((100 * a) / b) : 100).toString().padStart(3) + '%';
let grand = { u: [0, 0, 0], c: [0, 0, 0] };
for (const [name, c] of Object.entries(CONDITIONS)) {
  if (only && !only.split(',').some((o) => name.includes(o))) continue;
  const cal = calibrate(c);
  console.log(`\n${name}  (calibration recorded ${Object.keys(cal.measured).length} keys)`);
  console.log('                                  no calibration        calibrated');
  console.log('                                  heard   correct      heard   correct');
  const sum = { u: [0, 0, 0], c: [0, 0, 0] };
  for (const [tname, fn] of TESTS) {
    const u = fn(makeTracker(null, c), c);
    const k = fn(makeTracker(cal, c), c);
    for (const [key, s] of [['u', u], ['c', k]]) { sum[key][0] += s.hit; sum[key][1] += s.total; sum[key][2] += s.found; grand[key][0] += s.hit; grand[key][1] += s.total; grand[key][2] += s.found; }
    console.log(`  ${tname.padEnd(30)}  ${pct(u.hit, u.total)}    ${pct(u.hit, u.found)}        ${pct(k.hit, k.total)}    ${pct(k.hit, k.found)}`);
  }
  console.log(`  ${'ALL'.padEnd(30)}  ${pct(sum.u[0], sum.u[1])}    ${pct(sum.u[0], sum.u[2])}        ${pct(sum.c[0], sum.c[1])}    ${pct(sum.c[0], sum.c[2])}`);
}
console.log(`\nOVERALL  no calibration: heard ${pct(grand.u[0], grand.u[1])}, correct ${pct(grand.u[0], grand.u[2])}   ·   calibrated: heard ${pct(grand.c[0], grand.c[1])}, correct ${pct(grand.c[0], grand.c[2])}`);
