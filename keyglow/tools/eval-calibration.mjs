// Plays a whole calibration the way a person does it: the app lights a key, the person plays it a
// moment later (the previous key still ringing), the app records it and lights the next one. Now and
// then the person hits a neighbouring key first by mistake. Runs in several rooms.
//
//   KEYGLOW_PCM=<dir of 48 kHz .f32 samples> node tools/eval-calibration.mjs [--no-check]
//
// For each room: how many of the 61 keys were recorded from the right strike, how many recordings
// came from the wrong sound, how often the person had to play a key again, and how long it took.

import { SpectrumAnalyzer } from '../app/src/main/assets/web/js/audio/dsp.js';
import { KeyRecorder, NoiseRecorder, buildTemplates, calibrationReference } from '../app/src/main/assets/web/js/audio/tracker.js';
import bundled from '../app/src/main/assets/web/js/audio/piano-templates.js';
import { loadSampleSet, renderKey } from '../tests/helpers.mjs';
import { throughChannel, epianoKey, SR } from '../tests/channel.mjs';

const HOP = 720; // 15 ms, as in the app
const args = process.argv.slice(2);
const check = !args.includes('--no-check');
const set = loadSampleSet(process.env.KEYGLOW_PCM);
const an = new SpectrumAnalyzer(SR);
const reference = buildTemplates(an, { bundled });
const RANGE = [36, 96];
const REACTION = 0.45;   // seconds from the key lighting up to the person playing it
const PATIENCE = 1.4;    // seconds the person waits before playing a key again
const ADVANCE = Number(process.env.ADVANCE || 0.25); // the app's pause before lighting the next key

const ROOMS = {
  'quiet room': { mic: true },
  'echoey room': { mic: true, room: 0.6, wet: 0.5 },
  'fan running': { mic: true, room: 0.45, noise: 0.012 },
  'TV / people talking': { mic: true, room: 0.45, talk: 0.05 },
  'electric piano sound': { mic: true, room: 0.45, epiano: true },
  'playing softly': { mic: true, room: 0.45, gain: 0.25 },
};

function keySound(c, midi, seconds) {
  const g = c.gain ?? 1;
  const dry = c.epiano ? epianoKey(midi, seconds, 0.8 * g) : renderKey(set, midi, SR, seconds, 0.8 * g);
  return throughChannel(dry, { ...c, noise: 0, gain: 1 }, midi, false);
}

/** What each key sounds like on its own in this room: the yardstick for the recordings. */
function truths(c) {
  const out = {};
  for (let m = RANGE[0] - 2; m <= RANGE[1] + 2; m++) {
    const buf = new Float32Array(Math.round(SR * 1.2));
    buf.set(keySound(c, m, 1.0).subarray(0, buf.length - Math.round(0.1 * SR)), Math.round(0.1 * SR));
    const rec = new KeyRecorder(an, 1e-6);
    for (let e = an.n; e < buf.length; e += HOP) if (rec.feed(buf, e / SR, e - an.n) === 'done') break;
    out[m] = rec.template();
  }
  return out;
}
const cos = (a, b) => { let d = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return d / Math.sqrt(x * y + 1e-20); };

function runRoom(name, c) {
  const keys = [];
  for (let m = RANGE[0]; m <= RANGE[1]; m++) keys.push(m);
  const seconds = 4 + keys.length * 3;
  // The room on its own: noise, talking… through the microphone.
  const buf = throughChannel(new Float32Array(Math.round(seconds * SR)), c, 3, true);
  const addNote = (midi, t) => {
    const k = keySound(c, midi, 0.9);
    const start = Math.round(t * SR);
    for (let i = 0; i < k.length && start + i < buf.length; i++) buf[start + i] += k[i];
  };
  // Calibration starts with ~1.5 s of the room on its own.
  const nr = new NoiseRecorder(an);
  for (let e = an.n; e < 1.5 * SR; e += HOP) nr.feed(buf, e - an.n);
  const noise = nr.result();

  const truth = truths(c);
  let i = 0;
  let lit = 1.7;          // when the current key lit up
  let ready = lit;        // when the app starts listening for it
  let rec = null;
  let plays = [];         // strikes the person makes for the current key: {midi, t}
  let replays = 0, rejections = 0, wrongRecordings = 0, good = 0;
  const quality = [];
  const recorded = {}; // what the app has recorded so far, as it would
  const plan = (t) => {
    const midi = keys[i];
    plays = [];
    // Every 12th key the person first catches the neighbour, then plays the right one.
    if (i % 12 === 5) { const wrong = midi + (i % 24 === 5 ? 1 : -1); addNote(wrong, t + REACTION); plays.push({ midi: wrong, t: t + REACTION }); addNote(midi, t + REACTION + 0.7); plays.push({ midi, t: t + REACTION + 0.7 }); }
    else { addNote(midi, t + REACTION); plays.push({ midi, t: t + REACTION }); }
  };
  plan(lit);
  for (let end = an.n; end <= buf.length && i < keys.length; end += HOP) {
    const t = end / SR;
    if (t < ready) continue;
    if (!rec) rec = new KeyRecorder(an, noise.level, check ? { target: keys[i], ...calibrationReference(keys[i], recorded, reference) } : {});
    if (!rec.noise) rec.noise = noise.spectrum;
    // The person plays the key again if nothing happened for a while.
    const lastPlay = plays[plays.length - 1];
    if (rec.started < 0 && t > lastPlay.t + PATIENCE) { addNote(keys[i], t + 0.05); plays.push({ midi: keys[i], t: t + 0.05 }); replays++; }
    const st = rec.feed(buf, t, end - an.n);
    if (st === 'rejected') rejections++;
    if (st !== 'done') continue;
    // Which strike was recorded? The one that started just before the recording did.
    const at = rec.started;
    const strike = [...plays].reverse().find((p) => p.t <= at + 0.02 && at - p.t < 0.35);
    const ownTruth = truth[keys[i]];
    const tpl = rec.template();
    recorded[keys[i]] = tpl;
    let bestM = null, bestS = -1;
    for (let d = -2; d <= 2; d++) { const s = cos(tpl, truth[keys[i] + d]); if (s > bestS) { bestS = s; bestM = keys[i] + d; } }
    const right = strike && strike.midi === keys[i] && bestM === keys[i];
    if (right) { good++; quality.push(cos(tpl, ownTruth)); } else wrongRecordings++;
    i++;
    rec = null;
    if (i < keys.length) { lit = t + ADVANCE; ready = lit; plan(lit); }
  }
  const took = i >= keys.length ? lit : null;
  const q = quality.length ? quality.reduce((a, b) => a + b, 0) / quality.length : 0;
  console.log(`${name.padEnd(22)} recorded right ${String(good).padStart(2)}/${keys.length} · wrong ${String(wrongRecordings).padStart(2)} · played again ${String(replays).padStart(2)} · sounds turned away ${String(rejections).padStart(3)} · ${took ? `${Math.round(took)} s` : 'did not finish'} · match ${(q * 100).toFixed(0)}%`);
  return { good, wrong: wrongRecordings, replays, total: keys.length };
}

console.log(check ? 'With the pitch check (the app now)' : 'Without the pitch check');
const sum = { good: 0, wrong: 0, replays: 0, total: 0 };
for (const [name, c] of Object.entries(ROOMS)) {
  const r = runRoom(name, c);
  for (const k of Object.keys(sum)) sum[k] += r[k];
}
console.log(`ALL: ${sum.good}/${sum.total} recorded right, ${sum.wrong} wrong, ${sum.replays} keys played again`);
