// Turns microphone audio into note-on / note-off events (see dsp.js for the method).
// Pure JavaScript: the app feeds it from Web Audio, the tests feed it from decoded files.

import {
  SpectrumAnalyzer, Decomposer, NUM_BANDS, KEY_LO, KEY_HI,
  normalize, shiftTemplate, synthTemplate, defaultNoiseTemplate, unpackTemplate,
} from './dsp.js';

export const DEFAULT_TUNING = {
  iters: 12,
  sparsity: 0.04,
  subtract: 1.0,       // how much of the room's steady noise to take out of each frame
  absOn: 2.5,          // × what the room's noise alone would read as on that key
  // Per level of trust [note the lesson expects, free play, unexpected during a lesson]:
  absTier: [0.5, 1, 1.5],          // × absOn
  relTier: [0.03, 0.12, 0.22],     // share of all note energy a new note needs
  purityTier: [0.25, 0.38, 0.6],   // share of the sound in a key's own bands that the key explains
  peakTier: [0.06, 0.15, 0.3],     // × the loudest key sounding
  confirmTier: [1, 3, 4],          // frames it must stay strong before it counts (speech rarely does)
  purityCalibrated: [0.25, 0.4, 0.7], // with calibrated templates real notes fit better, so ask for more
  rise: 2.2,           // activation must jump by this factor over the last ~100 ms
  riseExpected: 1.7,
  flux: 0.25,          // share of a key's sound that must be new (struck, not ringing on)
  fluxExpected: 0.15,
  fluxLag: 3,          // frames back to compare with
  release: 0.12,       // note ends below this share of its peak…
  relOff: 0.02,        // …or this share of everything sounding
  minGap: 0.09,        // seconds before the same key can strike again
  historyFrames: 7,
  adapt: false,        // learn each key's sound from notes a lesson asked for (see learn())
  adaptAmount: 0.3,    // how far one heard note moves a key's template
};

/**
 * Builds the 88 key templates: measured ones from calibration first, then a nearby measured one
 * shifted into place, then the bundled piano ones, then synthetic ones.
 */
export function buildTemplates(analyzer, { measured = {}, bundled = {} } = {}) {
  const out = {};
  const measuredKeys = Object.keys(measured).map(Number).sort((a, b) => a - b);
  const bundledKeys = Object.keys(bundled).map(Number).sort((a, b) => a - b);
  const get = (src, m) => (typeof src[m] === 'string' ? unpackTemplate(src[m]) : normalize(src[m]));
  for (let m = KEY_LO; m <= KEY_HI; m++) {
    if (measured[m]) { out[m] = get(measured, m); continue; }
    const near = nearest(measuredKeys, m);
    if (near != null && Math.abs(near - m) <= 4) { out[m] = shiftTemplate(get(measured, near), m - near); continue; }
    if (bundled[m]) { out[m] = get(bundled, m); continue; }
    const nb = nearest(bundledKeys, m);
    if (nb != null && Math.abs(nb - m) <= 3) { out[m] = shiftTemplate(get(bundled, nb), m - nb); continue; }
    out[m] = synthTemplate(m, analyzer);
  }
  return out;
}

function nearest(sorted, m) {
  let best = null;
  for (const k of sorted) if (best == null || Math.abs(k - m) < Math.abs(best - m)) best = k;
  return best;
}

export class NoteTracker {
  /**
   * @param opts.sampleRate
   * @param opts.range         [lowest, highest] key on the keyboard
   * @param opts.templates     {midi: Float32Array} (from buildTemplates)
   * @param opts.noise         Float32Array room-noise template, or null
   * @param opts.noiseLevel    measured room noise (sum of bands), or 0 to learn it on the fly
   * @param opts.noiseSpectrum measured room noise per band, or null
   * @param opts.calibrated    true when the templates were recorded from this keyboard
   * @param opts.onLearned     (midi, template) called when a key's template has been refined
   */
  constructor(opts) {
    this.analyzer = opts.analyzer || new SpectrumAnalyzer(opts.sampleRate);
    this.tuning = { ...DEFAULT_TUNING, ...(opts.tuning || {}) };
    if (opts.calibrated && !(opts.tuning && opts.tuning.purityTier)) this.tuning.purityTier = this.tuning.purityCalibrated;
    this.sensitivity = opts.sensitivity ?? 1;
    this.baseNoise = opts.noiseLevel || 0;
    this.baseSpectrum = opts.noiseSpectrum || null;
    this.noiseLevel = this.baseNoise;
    this.onLearned = opts.onLearned || null;
    this.expected = new Set();
    this.lesson = false;
    this.suppressed = new Map(); // midi → until (notes the app itself is playing)
    // Room noise, band by band: a smoothed spectrum and its lowest value over the last few seconds.
    this.smooth = new Float32Array(NUM_BANDS);
    this.noiseBands = new Float32Array(NUM_BANDS);
    if (this.baseSpectrum) this.noiseBands.set(this.baseSpectrum);
    this.blockMinB = new Float32Array(NUM_BANDS).fill(Infinity);
    this.blocks = [];
    this.blockStart = -1;
    this.blockMin = Infinity;
    this.blockMins = [];
    this.frames = 0;
    this.clean = new Float32Array(NUM_BANDS);
    this.setTemplates(opts.templates, opts.noise, opts.range || [36, 96]);
  }

  setTemplates(templates, noise, range) {
    this.range = range;
    this.keys = [];
    const cols = [];
    for (let m = range[0]; m <= range[1]; m++) { this.keys.push(m); cols.push(Float32Array.from(templates[m])); }
    this.noiseIndex = cols.length;
    cols.push(noise || defaultNoiseTemplate());
    // A flat column soaks up clicks and knocks so they do not turn into notes.
    cols.push(normalize(new Float32Array(NUM_BANDS).fill(1)));
    this.decomposer = new Decomposer(cols);
    const K = this.keys.length;
    this.hist = Array.from({ length: K }, () => new Float32Array(this.tuning.historyFrames));
    this.histPos = 0;
    this.state = Array.from({ length: K }, () => ({ on: false, peak: 0, since: -1, last: -1, pending: -1, pendingE: 0, confirm: 0 }));
    this.lam = new Float64Array(cols.length).fill(this.tuning.sparsity);
    this.lam[this.noiseIndex] = 0;
    this.lam[this.noiseIndex + 1] = 0;
    this.levels = new Float32Array(K);
    this.past = Array.from({ length: this.tuning.fluxLag }, () => new Float32Array(NUM_BANDS));
    this.pastPos = 0;
    this.flux = new Float32Array(K);
    this.purity = new Float32Array(K);
    this.floor = new Float32Array(K);
    this.energy2 = new Float32Array(K); // Σ w² per key
    for (let k = 0; k < K; k++) this.measureColumn(k);
    this.learning = new Map(); // key index → {sum, frames}
    this.updateFloors();
  }

  measureColumn(k) {
    const w = this.decomposer.W[k], s = this.decomposer.support[k];
    let e2 = 0;
    for (let j = 0; j < s.length; j++) e2 += w[s[j]] * w[s[j]];
    this.energy2[k] = e2 || 1;
  }

  /** What steady room noise alone would read as on each key. */
  updateFloors() {
    const W = this.decomposer.W, support = this.decomposer.support, N = this.noiseBands;
    let total = 0;
    for (let b = 0; b < NUM_BANDS; b++) total += N[b];
    this.noiseTotal = total;
    for (let k = 0; k < this.keys.length; k++) {
      const w = W[k], s = support[k];
      let dot = 0;
      for (let j = 0; j < s.length; j++) dot += w[s[j]] * N[s[j]];
      this.floor[k] = dot / this.energy2[k];
    }
  }

  /** For each key: how much of the sound in its bands is new since a few frames ago. */
  computeFlux(bands) {
    const prev = this.past[this.pastPos];
    const W = this.decomposer.W, support = this.decomposer.support;
    for (let k = 0; k < this.keys.length; k++) {
      const w = W[k], s = support[k];
      let num = 0, den = 1e-12;
      for (let j = 0; j < s.length; j++) {
        const b = s[j];
        const d = bands[b] - prev[b];
        if (d > 0) num += w[b] * d;
        den += w[b] * bands[b];
      }
      this.flux[k] = num / den;
    }
    prev.set(bands);
    this.pastPos = (this.pastPos + 1) % this.past.length;
  }

  /**
   * For each key: of the sound in its own bands, how much does this key account for?
   * A real note explains most of its bands; an octave "ghost" sits in bands a lower note explains.
   */
  computePurity(h) {
    const W = this.decomposer.W, support = this.decomposer.support, approx = this.decomposer.approx;
    for (let k = 0; k < this.keys.length; k++) {
      const hk = h[k];
      if (hk <= 0) { this.purity[k] = 0; continue; }
      const w = W[k], s = support[k];
      let p = 0;
      for (let j = 0; j < s.length; j++) { const b = s[j]; p += (w[b] * w[b] * hk) / approx[b]; }
      this.purity[k] = p;
    }
  }

  /** Notes a lesson is waiting for. Pass null outside lessons (free play): nothing is "unexpected" then. */
  setExpected(midis) { this.lesson = !!midis; this.expected = new Set(midis || []); }

  /**
   * Room noise. Overall level: the quietest moment of each half second, lowest over the last 8 s.
   * Per band: the lowest smoothed value over the last 3 s. Both stay near the calibrated values so a
   * long passage of playing cannot pass for "noise".
   */
  trackNoise(raw, total, time) {
    const first = this.blockStart < 0;
    if (first) { this.blockStart = time; this.smooth.set(raw); if (!this.baseSpectrum) this.noiseBands.set(raw); }
    if (total < this.blockMin) this.blockMin = total;
    if (!this.noiseLevel) this.noiseLevel = total;
    const S = this.smooth, mins = this.blockMinB, N = this.noiseBands;
    for (let b = 0; b < NUM_BANDS; b++) {
      S[b] += 0.15 * (raw[b] - S[b]);
      if (S[b] < mins[b]) mins[b] = S[b];
      if (S[b] < N[b] * 0.8 && !this.baseSpectrum) N[b] = S[b]; // quieter than we thought: believe it at once
    }
    if (time - this.blockStart >= 0.5 || time < this.blockStart) {
      this.blockMins.push(this.blockMin);
      if (this.blockMins.length > 16) this.blockMins.shift();
      this.blockMin = Infinity;
      this.blockStart = time;
      let est = Math.min(...this.blockMins);
      if (this.baseNoise) est = Math.min(this.baseNoise * 3, Math.max(this.baseNoise * 0.9, est));
      this.noiseLevel = est;
      this.blocks.push(Float32Array.from(mins));
      if (this.blocks.length > 6) this.blocks.shift();
      mins.fill(Infinity);
      const base = this.baseSpectrum;
      for (let b = 0; b < NUM_BANDS; b++) {
        let m = Infinity;
        for (const blk of this.blocks) if (blk[b] < m) m = blk[b];
        m *= 1.15; // a minimum reads a little under the average
        if (base) m = Math.min(base[b] * 3 + 1e-7, Math.max(base[b] * 0.7, m));
        N[b] = m;
      }
      this.updateFloors();
    } else if (total < this.noiseLevel) {
      this.noiseLevel = total;
      if (this.baseNoise) this.noiseLevel = Math.max(this.baseNoise * 0.9, total);
    }
    if (first) this.updateFloors();
  }

  /** Ignore a key for a while (the app is playing it through the speaker). */
  suppress(midi, until) { this.suppressed.set(midi, Math.max(until, this.suppressed.get(midi) || 0)); }

  isMuted(midi, time) {
    const sup = this.suppressed.get(midi);
    if (!sup) return false;
    if (sup < time) { this.suppressed.delete(midi); return false; }
    return true;
  }

  get windowSize() { return this.analyzer.n; }

  /** Analyse the latest window of samples at `time` (seconds). Returns the events in this frame. */
  process(samples, time, offset = 0) {
    const { bands: raw, rms } = this.analyzer.analyze(samples, offset);
    const T = this.tuning;
    let total = 0;
    for (let b = 0; b < NUM_BANDS; b++) total += raw[b];
    this.trackNoise(raw, total, time);
    // Take the steady room noise out, band by band.
    const v = this.clean, N = this.noiseBands;
    let cleanTotal = 0;
    for (let b = 0; b < NUM_BANDS; b++) { const x = raw[b] - T.subtract * N[b]; v[b] = x > 0 ? x : 0; cleanTotal += v[b]; }
    const events = [];
    const K = this.keys.length;
    const sens = this.sensitivity;
    let h;
    const silent = total < this.noiseLevel * 1.25 || cleanTotal < this.noiseTotal * 0.12;
    if (silent) { h = this.decomposer.h; h.fill(0); this.purity.fill(0); }
    else { h = this.decomposer.solve(v, T.iters, this.lam); this.computePurity(h); }
    this.computeFlux(v);
    let noteSum = 0, maxE = 0;
    for (let k = 0; k < K; k++) { noteSum += h[k]; if (h[k] > maxE) maxE = h[k]; }
    const pos = this.histPos;
    this.time = time;
    for (let k = 0; k < K; k++) {
      const e = h[k];
      this.levels[k] = e;
      const hist = this.hist[k];
      let minRecent = Infinity;
      for (let i = 0; i < hist.length; i++) if (hist[i] < minRecent) minRecent = hist[i];
      hist[pos] = e;
      const st = this.state[k];
      const midi = this.keys[k];
      const exp = this.expected.has(midi);
      const muted = this.suppressed.size ? this.isMuted(midi, time) : false;
      const share = noteSum > 0 ? e / noteSum : 0;
      const floor = Math.max(this.floor[k], 1e-6) * T.absOn / sens;
      // Three levels of trust: a note the lesson is waiting for, any note in free play, and a note
      // nobody asked for in the middle of a lesson (most likely talk, a knock or an echo).
      const tier = exp ? 0 : (this.lesson ? 2 : 1);
      const strongEnough = e > floor * T.absTier[tier]
        && share >= T.relTier[tier] / sens
        && this.purity[k] >= T.purityTier[tier] / sens
        && e >= maxE * T.peakTier[tier];
      const fresh = this.flux[k] >= (exp ? T.fluxExpected : T.flux);
      const jumped = fresh && e > minRecent * (exp ? T.riseExpected : T.rise) + floor * 0.25;
      if (!st.on) {
        if (st.pending >= 0) {
          // A candidate from an earlier frame: keep it if it stays strong and no other key
          // explains it (the hammer's thump smears across nearby keys).
          if (strongEnough && e >= st.pendingE * 0.5 && !muted) {
            if (++st.confirm >= T.confirmTier[tier]) {
              if (!this.dominated(k, h, time)) {
                st.on = true; st.peak = Math.max(e, st.pendingE); st.since = st.pending; st.last = st.pending;
                events.push({ type: 'on', midi, time: st.pending, velocity: Math.min(1, Math.sqrt(st.peak / (floor * 12))) });
              }
              st.pending = -1;
            }
          } else st.pending = -1;
        } else if (strongEnough && jumped && !muted && time - st.last >= T.minGap) {
          st.pending = time; st.pendingE = e; st.confirm = 0;
        }
      } else {
        if (e > st.peak) st.peak = e;
        const faded = e < st.peak * T.release || share < T.relOff || e < floor * 0.4;
        if (faded) {
          st.on = false;
          events.push({ type: 'off', midi, time });
          if (T.adapt) this.finishLearning(k);
        } else if (jumped && strongEnough && e > st.peak * 0.6 && time - st.last >= Math.max(T.minGap, 0.12) && minRecent < st.peak * 0.55) {
          // Struck again while still ringing.
          st.peak = e; st.last = time; st.since = time;
          events.push({ type: 'off', midi, time });
          events.push({ type: 'on', midi, time, velocity: Math.min(1, Math.sqrt(e / (floor * 12))) });
        } else if (T.adapt && exp) this.learn(k, v, share, time);
      }
    }
    this.histPos = (pos + 1) % T.historyFrames;
    this.lastTotal = total;
    this.lastRms = rms;
    return events;
  }

  /** True when another key explains this one: a much louder neighbour, or a loud note an octave below. */
  dominated(k, h, time) {
    const e = h[k];
    const midi = this.keys[k];
    const low = midi < 55; // low notes smear across neighbours more
    for (const d of [-2, -1, 1, 2]) {
      const j = k + d;
      if (j < 0 || j >= this.keys.length) continue;
      const st = this.state[j];
      // A neighbour that has itself just been struck casts the strongest shadow.
      const justStruck = st.pending >= 0 || (st.on && time - st.since < 0.12);
      const ratio = Math.abs(d) === 1 ? (justStruck ? 1 : 1.6) : (justStruck || low ? 2 : 3);
      if (h[j] > e * ratio) return true;
    }
    // Harmonics of a loud note light up the keys an octave and a twelfth above it — whether that
    // note was played by the person or by the app's own speaker. Unless the lesson asks for this key.
    if (!this.expected.has(midi)) {
      for (const d of [12, 19, 24]) {
        const j = k - d;
        if (j < 0) continue;
        const st = this.state[j];
        if (h[j] > e * (d === 12 ? 2.2 : 3) && (st.on || st.pending >= 0 || this.suppressed.has(this.keys[j]))) return true;
      }
    }
    return false;
  }

  // ---- Learning while you play --------------------------------------------------------------------
  // When a lesson is waiting for exactly one note and that note is what sounds, the frames are a
  // free, labelled recording of that key on this keyboard, in this room. Blend them into its
  // template (and, gently, into unmeasured neighbours) so detection keeps getting better.

  learn(k, v, share, time) {
    if (this.expected.size !== 1 || share < 0.75 || this.purity[k] < 0.6) return;
    const age = time - this.state[k].since;
    if (age < 0.045 || age > 0.4) return;
    let L = this.learning.get(k);
    if (!L) { L = { sum: new Float64Array(NUM_BANDS), frames: 0 }; this.learning.set(k, L); }
    let tot = 0;
    for (let b = 0; b < NUM_BANDS; b++) tot += v[b];
    if (tot <= 0) return;
    for (let b = 0; b < NUM_BANDS; b++) L.sum[b] += v[b] / tot;
    L.frames++;
  }

  finishLearning(k) {
    const L = this.learning.get(k);
    if (!L) return;
    this.learning.delete(k);
    if (L.frames < 6) return;
    const heard = normalize(L.sum);
    const amt = this.tuning.adaptAmount;
    this.blend(k, heard, amt);
    this.learnCount = (this.learnCount || 0) + 1;
    if (this.onLearned) this.onLearned(this.keys[k], this.decomposer.W[k]);
    for (const d of [-2, -1, 1, 2]) {
      const j = k + d;
      if (j < 0 || j >= this.keys.length) continue;
      this.blend(j, shiftTemplate(heard, d), amt * (Math.abs(d) === 1 ? 0.4 : 0.2));
    }
    this.updateFloors();
  }

  blend(k, heard, amount) {
    const w = this.decomposer.W[k];
    let sum = 0;
    for (let b = 0; b < NUM_BANDS; b++) { w[b] = w[b] * (1 - amount) + heard[b] * amount; if (w[b] < 1e-5) w[b] = 0; sum += w[b]; }
    for (let b = 0; b < NUM_BANDS; b++) w[b] /= sum;
    this.decomposer.refreshColumn(k);
    this.measureColumn(k);
  }

  /** Keys currently held, by MIDI number. */
  held() {
    const out = [];
    this.state.forEach((s, k) => { if (s.on) out.push(this.keys[k]); });
    return out;
  }

  reset() {
    this.state.forEach((s) => { s.on = false; s.peak = 0; s.pending = -1; s.last = -1; s.since = -1; });
    this.suppressed.clear();
    this.hist.forEach((h) => h.fill(0));
    this.decomposer.h.fill(0);
    this.learning.clear();
  }
}

// ---- Calibration -----------------------------------------------------------------------------------

/**
 * Records what one key sounds like, during calibration.
 *
 * Built for playing the keys one after another in a room that is not silent:
 *  - it waits for a fresh strike (the sound must jump up), so the previous key still ringing, or a
 *    steady noise, does not start a recording;
 *  - when told which key it is waiting for, it checks the strike sounds like that key and not a
 *    neighbour or a voice before recording it ('rejected' otherwise, and it keeps listening);
 *  - it takes out whatever was already sounding just before the strike, so the previous key's
 *    ring does not end up in this key's recording.
 */
export class KeyRecorder {
  /**
   * @param opts.target        MIDI note the person was asked to play (enables the pitch check)
   * @param opts.reference     {midi: Float32Array} templates to check the pitch against
   * @param opts.force         record the next strike without checking it
   * @param opts.minMatch      how much like the reference a sound must be to count as a key at all
   * @param opts.recordSeconds how long to listen after the strike
   */
  constructor(analyzer, noiseLevel, opts = {}) {
    this.analyzer = analyzer;
    this.noiseLevel = noiseLevel;
    this.target = opts.target ?? null;
    this.reference = opts.reference || null;
    this.force = !!opts.force;
    this.minMatch = opts.minMatch ?? KeyRecorder.MIN_MATCH;
    this.recordSeconds = opts.recordSeconds ?? 0.35;
    this.v = new Float32Array(NUM_BANDS);
    this.reset();
  }

  reset() {
    this.sum = new Float64Array(NUM_BANDS);
    this.frames = 0;
    this.peak = 0;
    this.started = -1;
    this.armed = 0;
    this.baseline = null;
    this.history = []; // recent frames before a strike: {total, spectrum}
    this.blocked = false;
    this.rejected = null;
  }

  /** Returns 'waiting' | 'rejected' | 'recording' | 'done'. */
  feed(samples, time, offset = 0) {
    const { bands } = this.analyzer.analyze(samples, offset);
    // Sound above the room's own noise, band by band (so a fan or hum does not hide a quiet key).
    const v = this.v;
    let total = 0;
    for (let b = 0; b < NUM_BANDS; b++) { const x = bands[b] - 1.5 * this.noiseSpectrum(b); v[b] = x > 0 ? x : 0; total += v[b]; }
    if (this.started < 0) return this.listen(v, total, time);
    if (total > this.peak) this.peak = total;
    const age = time - this.started;
    // Skip the hammer's thump (first 40 ms), then collect while the note is still strong.
    if (age > 0.04 && total > this.peak * 0.2) {
      const base = this.baseline;
      for (let b = 0; b < NUM_BANDS; b++) { const x = v[b] - (base ? base[b] : 0); if (x > 0) this.sum[b] += x; }
      this.frames++;
    }
    if (age > this.recordSeconds || (age > 0.1 && total < this.peak * 0.2)) {
      if (this.frames < 3) { this.reset(); return 'waiting'; }
      // Now that the whole note is in, check it is the key we asked for.
      if (this.target != null && this.reference && !this.force) {
        const verdict = this.check(this.template());
        if (!verdict.ok) {
          const peak = this.peak;
          this.reset();
          this.rejected = verdict;
          this.blocked = true; this.blockPeak = peak; this.blockAt = time;
          return 'rejected';
        }
      }
      return 'done';
    }
    return 'recording';
  }

  listen(v, total, time) {
    const hist = this.history;
    const push = () => {
      hist.push({ total, spectrum: Float32Array.from(v) });
      if (hist.length > 6) hist.shift();
    };
    // Listen for a moment first: a strike is judged against what was sounding just before it.
    if (hist.length < 3) { push(); return 'waiting'; }
    let before = Infinity;
    for (const h of hist) if (h.total < before) before = h.total;
    // After a rejected sound, wait for it to die down before listening again.
    if (this.blocked) {
      if (total < this.blockPeak * 0.45 || time - this.blockAt > 0.7) this.blocked = false;
      else { if (total > this.blockPeak) this.blockPeak = total; push(); return 'waiting'; }
    }
    const loud = total > this.noiseLevel * (this.noise ? 0.5 : 4);
    const rising = total > before * 1.8 + this.noiseLevel * 0.05;
    if (loud && (rising || this.armed > 0)) {
      if (this.armed === 0) {
        // What was sounding just before the strike (usually the previous key, still ringing).
        let quiet = hist[0];
        for (const h of hist) if (h.total < quiet.total) quiet = h;
        this.baseline = quiet ? quiet.spectrum : null;
      }
      this.armed++;
    } else this.armed = 0;
    push();
    if (this.armed < 2) return 'waiting';
    this.started = time;
    this.peak = total;
    return 'waiting';
  }

  /**
   * Does the recorded note match the key we are waiting for, rather than a neighbour or a voice?
   * Low keys sit so close together that the grand-piano references can barely tell neighbours apart,
   * so a near-tie counts as a match: the check is there to catch clear mistakes and noise.
   */
  check(t) {
    let best = null, bestScore = -1, targetScore = 0;
    for (let d = -2; d <= 2; d++) {
      const m = this.target + d;
      const w = this.reference[m];
      if (!w) continue;
      const s = cosine(t, w);
      if (m === this.target) targetScore = s;
      if (s > bestScore) { bestScore = s; best = m; }
    }
    const ok = targetScore >= this.minMatch && (best === this.target || targetScore >= bestScore * KeyRecorder.TIE);
    return { ok, heard: bestScore >= this.minMatch ? best : null, score: targetScore };
  }

  noiseSpectrum(b) { return this.noise ? this.noise[b] : 0; }

  template() { return normalize(this.sum); }

  /** Which key this recording sounds most like. */
  bestMatch(templates) {
    const t = this.template();
    let best = null, bestScore = -1;
    for (const [m, w] of Object.entries(templates)) {
      const s = cosine(t, w);
      if (s > bestScore) { bestScore = s; best = Number(m); }
    }
    return { midi: best, score: bestScore };
  }
}
KeyRecorder.MIN_MATCH = 0.3;  // below this it does not sound like a key at all (talk, knocks)
KeyRecorder.MIN_MATCH_OWN = 0.6; // …once the references come from this keyboard itself
KeyRecorder.TIE = 0.93;       // within this share of the best neighbour counts as a match

/**
 * What the keys around `target` should sound like, for checking a calibration recording: keys already
 * recorded from this keyboard (moved up or down a little) where there are any nearby, otherwise the
 * grand-piano references. Returns {reference, own, minMatch} for KeyRecorder.
 */
export function calibrationReference(target, recorded, fallback) {
  const have = Object.keys(recorded || {}).map(Number);
  const reference = {};
  let own = false;
  for (let d = -2; d <= 2; d++) {
    const m = target + d;
    let near = null;
    for (const k of have) if (Math.abs(k - m) <= 4 && (near == null || Math.abs(k - m) < Math.abs(near - m))) near = k;
    if (near != null) { reference[m] = near === m ? recorded[near] : shiftTemplate(recorded[near], m - near); if (d === 0) own = true; }
    else if (fallback[m]) reference[m] = fallback[m];
  }
  return { reference, own, minMatch: own ? KeyRecorder.MIN_MATCH_OWN : KeyRecorder.MIN_MATCH };
}

function cosine(a, b) {
  let dot = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return dot / Math.sqrt(x * y + 1e-20);
}

/** Measures room noise: average spectrum and level over ~1.5 s of quiet. */
export class NoiseRecorder {
  constructor(analyzer) {
    this.analyzer = analyzer;
    this.sum = new Float64Array(NUM_BANDS);
    this.totals = [];
  }

  feed(samples, offset = 0) {
    const { bands } = this.analyzer.analyze(samples, offset);
    let total = 0;
    for (let b = 0; b < NUM_BANDS; b++) { this.sum[b] += bands[b]; total += bands[b]; }
    this.totals.push(total);
  }

  result() {
    const sorted = [...this.totals].sort((a, b) => a - b);
    const level = sorted[Math.floor(sorted.length * 0.6)] || 0;
    return { template: normalize(this.sum), level, spectrum: Float32Array.from(this.sum, (v) => v / Math.max(1, this.totals.length)) };
  }
}
