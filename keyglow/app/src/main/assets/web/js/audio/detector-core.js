// The detector as one unit that takes audio windows and commands and reports back with messages.
// It runs in a Web Worker fed by the audio thread (detector-worker.js) and, on tablets where that
// is not possible, on the main thread (see mic.js). Either way the same code does the listening.

import { SpectrumAnalyzer, packTemplate, unpackTemplate, KEY_LO, KEY_HI } from './dsp.js';
import { NoteTracker, buildTemplates, KeyRecorder, NoiseRecorder, calibrationReference } from './tracker.js';
import bundled from './piano-templates.js';

export class DetectorCore {
  constructor(sampleRate, emit) {
    this.sampleRate = sampleRate;
    this.analyzer = new SpectrumAnalyzer(sampleRate);
    this.emit = emit;
    this.task = null;
    this.lastLevels = 0;
    this.configure({});
  }

  get windowSize() { return this.analyzer.n; }

  /**
   * cfg: {measured: {midi: packed}, learned: {midi: packed}, noise: packed|null, noiseLevel,
   *       noiseSpectrum: number[]|null, range: [lo, hi], sensitivity, adapt}
   */
  configure(cfg) {
    this.cfg = cfg;
    const measured = cfg.measured || {};
    // Keys refined during lessons build on whatever they started from, so they come first.
    this.templates = buildTemplates(this.analyzer, { measured: { ...measured, ...(cfg.learned || {}) }, bundled });
    const range = cfg.range || [36, 96];
    this.tracker = new NoteTracker({
      analyzer: this.analyzer,
      range: [Math.max(KEY_LO, range[0]), Math.min(KEY_HI, range[1])],
      templates: this.templates,
      calibrated: Object.keys(measured).length > 0,
      noise: cfg.noise ? unpackTemplate(cfg.noise) : null,
      noiseLevel: cfg.noiseLevel || 0,
      noiseSpectrum: cfg.noiseSpectrum ? Float32Array.from(cfg.noiseSpectrum) : null,
      sensitivity: cfg.sensitivity ?? 1,
      tuning: { adapt: cfg.adapt === true }, // learning from lessons: tested, no clear gain yet, so off
      onLearned: (midi, template) => this.emit({ type: 'learned', midi, template: packTemplate(template) }),
    });
  }

  /** One analysis window ending at `time` (AudioContext seconds). */
  feed(buf, time, offset = 0) {
    if (this.task) { this.task(buf, time, offset); return; }
    const tr = this.tracker;
    const events = tr.process(buf, time, offset);
    if (events.length) this.emit({ type: 'events', events });
    if (time - this.lastLevels >= 0.05 || time < this.lastLevels) {
      this.lastLevels = time;
      this.emit({ type: 'levels', rms: tr.lastRms, total: tr.lastTotal, noise: tr.noiseLevel, held: tr.held(), keys: tr.keys, levels: Float32Array.from(tr.levels) });
    }
  }

  command(msg) {
    const tr = this.tracker;
    switch (msg.cmd) {
      case 'configure': this.configure(msg.cfg); break;
      case 'expected': tr.setExpected(msg.midis); break;
      case 'suppress': tr.suppress(msg.midi, msg.until); break;
      case 'sensitivity': tr.sensitivity = msg.value; break;
      case 'cancel': this.task = null; break;
      case 'measureNoise': this.measureNoise(msg.seconds || 1.5); break;
      case 'recordKey': this.recordKey(msg.noise, msg.target, msg.force); break;
      case 'calBegin': this.calRecorded = {}; for (const [m, t] of Object.entries(msg.templates || {})) this.calRecorded[m] = unpackTemplate(t); break;
      case 'calForget': if (this.calRecorded) delete this.calRecorded[msg.midi]; break;
      default: break;
    }
  }

  /** Room noise over a few quiet seconds. */
  measureNoise(seconds) {
    const rec = new NoiseRecorder(this.analyzer);
    let start = null;
    this.task = (buf, time, offset) => {
      if (start == null) start = time;
      rec.feed(buf, offset);
      const p = (time - start) / seconds;
      this.emit({ type: 'noiseProgress', value: Math.min(1, p) });
      if (p >= 1) { this.task = null; this.emit({ type: 'noise', result: rec.result() }); }
    };
  }

  /**
   * Waits for one key and records what it sounds like. With a target, it checks the sound against
   * the keys already recorded in this calibration (or a grand piano for the first ones) and keeps
   * listening if it was a neighbouring key, a voice or a knock.
   */
  recordKey(noise, target = null, force = false) {
    if (!this.calRecorded) this.calRecorded = {};
    if (!this.grandPiano) this.grandPiano = buildTemplates(this.analyzer, { bundled });
    const check = target != null ? calibrationReference(target, this.calRecorded, this.grandPiano) : {};
    const rec = new KeyRecorder(this.analyzer, noise.level, { target, force, ...check });
    rec.noise = noise.spectrum;
    let last = '';
    this.task = (buf, time, offset) => {
      const st = rec.feed(buf, time, offset);
      if (st === 'rejected') { this.emit({ type: 'keyStatus', status: 'rejected', heard: rec.rejected?.heard ?? null }); last = 'waiting'; return; }
      if (st !== last) { last = st; this.emit({ type: 'keyStatus', status: st }); }
      if (st === 'done') {
        this.task = null;
        const template = rec.template();
        if (target != null) this.calRecorded[target] = template;
        this.emit({ type: 'key', template, match: rec.bestMatch(this.templates) });
      }
    };
  }
}
