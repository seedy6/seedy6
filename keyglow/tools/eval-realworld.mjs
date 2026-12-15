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
import { loadSampleSet, renderKey } from '../tests/helpers.mjs';
import { throughChannel, phrase as renderChannelPhrase, epianoKey } from '../tests/channel.mjs';

const SR = 48000; // must match tests/channel.mjs
const HOP = 720;
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const adapt = args.includes('--adapt');
const set = loadSampleSet(process.env.KEYGLOW_PCM);
const TUNE = process.env.TUNE ? JSON.parse(process.env.TUNE) : {};
const an = new SpectrumAnalyzer(SR);
const range = [36, 96];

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
  const buf = throughChannel(renderChannelPhrase(set, [...u, ...a], c), c, seed);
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
