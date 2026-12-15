// Listening through the microphone.
//
// Preferred path: an AudioWorklet on the audio thread hands every sample, in equal 15 ms hops and
// with exact timestamps, straight to a Web Worker that runs the detector (detector-core.js). Nothing
// the screen is doing can make it miss or double-count audio, and note times are sample-accurate.
//
// Fallback (older WebViews): the same detector on the main thread, fed by polling an AnalyserNode.

import { audioContext, resumeAudio, onAppSound } from './engine.js';
import { packTemplate } from './dsp.js';
import { emit } from '../input.js';
import { store } from '../store.js';

const HOP_SECONDS = 0.015;

let stream = null;
let source = null;
let backend = null; // {post(msg), stop(), kind}
let state = 'off'; // off | starting | on | denied | error
const stateListeners = new Set();
const levelListeners = new Set();
let pendingNoise = null; // {resolve, onProgress}
let pendingKey = null;   // {resolve, onStatus}
let expectedNow = null;

export const micState = () => state;
export const micBackend = () => (backend ? backend.kind : null);
export const onMicState = (fn) => { stateListeners.add(fn); return () => stateListeners.delete(fn); };
function setState(s) { state = s; for (const fn of stateListeners) fn(s); }

/** Listeners get {rms, levels: Float32Array per key, keys: [midi…], held: [midi…], noise, total} ~20 times a second. */
export const onMicLevels = (fn) => { levelListeners.add(fn); return () => levelListeners.delete(fn); };

export function calibration() {
  return store.get('calibration', null);
}

function detectorConfig() {
  const cal = calibration();
  const s = store.get('settings', {});
  return {
    measured: cal?.templates || {},
    noise: cal?.noise || null,
    noiseLevel: cal?.noiseLevel || 0,
    noiseSpectrum: cal?.noiseSpectrum || null,
    range: s.keyRange || [36, 96],
    sensitivity: s.micSensitivity ?? 1,
  };
}

/** AudioContext seconds → performance.now() milliseconds. */
function ctxToPerf(t) {
  return performance.now() - (audioContext().currentTime - t) * 1000;
}

function handle(msg) {
  switch (msg.type) {
    case 'events':
      for (const ev of msg.events) emit(ev.type, ev.midi, ev.velocity ?? 0.7, 'mic', ctxToPerf(ev.time));
      break;
    case 'levels':
      for (const fn of levelListeners) fn(msg);
      break;
    case 'noiseProgress':
      pendingNoise?.onProgress?.(msg.value);
      break;
    case 'noise': {
      const p = pendingNoise; pendingNoise = null;
      p?.resolve(msg.result);
      break;
    }
    case 'keyStatus':
      pendingKey?.onStatus?.(msg.status, msg.heard ?? null);
      break;
    case 'key': {
      const p = pendingKey; pendingKey = null;
      p?.resolve({ template: msg.template, match: msg.match });
      break;
    }
    default: break;
  }
}

// ---- Backends -------------------------------------------------------------------------------------

async function startWorkerBackend(c) {
  if (!c.audioWorklet || typeof Worker === 'undefined' || typeof AudioWorkletNode === 'undefined') throw new Error('no worklet');
  const worker = new Worker(new URL('./detector-worker.js', import.meta.url), { type: 'module' });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('worker timeout')), 4000);
    worker.onerror = (e) => { clearTimeout(timer); reject(new Error('worker failed: ' + (e.message || ''))); };
    worker.onmessage = (e) => { if (e.data.type === 'ready') { clearTimeout(timer); resolve(); } };
  });
  let node, mute;
  try {
    await c.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));
    const hop = Math.round(c.sampleRate * HOP_SECONDS);
    node = new AudioWorkletNode(c, 'keyglow-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { hop } });
    const channel = new MessageChannel();
    node.port.postMessage({ port: channel.port1 }, [channel.port1]);
    worker.onmessage = (e) => handle(e.data);
    worker.onerror = (e) => console.warn('detector worker', e.message);
    worker.postMessage({ cmd: 'init', sampleRate: c.sampleRate, cfg: detectorConfig(), port: channel.port2 }, [channel.port2]);
    // The node must be part of a path to the output to be run; keep it silent.
    mute = c.createGain();
    mute.gain.value = 0;
    source.connect(node).connect(mute).connect(c.destination);
  } catch (e) {
    worker.terminate();
    throw e;
  }
  return {
    kind: 'worker',
    post: (m) => worker.postMessage(m),
    stop: () => { try { source.disconnect(node); node.disconnect(); mute.disconnect(); } catch (e) { /* gone */ } worker.terminate(); },
  };
}

async function startLocalBackend(c) {
  const { DetectorCore } = await import('./detector-core.js');
  const core = new DetectorCore(c.sampleRate, handle);
  core.configure(detectorConfig());
  const analyser = c.createAnalyser();
  analyser.fftSize = Math.max(2048, core.windowSize);
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    core.feed(buf, c.currentTime, buf.length - core.windowSize);
  }, 12);
  return {
    kind: 'local',
    post: (m) => core.command(m),
    stop: () => { clearInterval(timer); try { source.disconnect(analyser); } catch (e) { /* gone */ } },
  };
}

export async function startMic() {
  if (state === 'on' || state === 'starting') return true;
  setState('starting');
  try {
    const c = await resumeAudio();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    source = c.createMediaStreamSource(stream);
    try {
      if (store.get('forceLocalMic', false)) throw new Error('forced'); // for testing the fallback
      backend = await startWorkerBackend(c);
    } catch (e) {
      console.warn('Keyglow: using the main-thread detector —', e.message);
      backend = await startLocalBackend(c);
    }
    backend.post({ cmd: 'expected', midis: expectedNow });
    setState('on');
    return true;
  } catch (e) {
    console.warn('microphone', e);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    setState(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'error');
    return false;
  }
}

export function stopMic() {
  if (backend) backend.stop();
  backend = null;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  try { source && source.disconnect(); } catch (e) { /* gone */ }
  source = null;
  pendingNoise = null;
  pendingKey = null;
  setState('off');
}

/** Rebuild the detector (after calibration or a change of keyboard range). */
export function reloadDetector() {
  if (!backend) return;
  backend.post({ cmd: 'configure', cfg: detectorConfig() });
  backend.post({ cmd: 'expected', midis: expectedNow });
}

/** Notes a lesson is waiting for; null outside lessons (free play). */
export function setExpected(midis) {
  expectedNow = midis ? [...midis] : null;
  if (backend) backend.post({ cmd: 'expected', midis: expectedNow });
}
export function suppress(midi, untilAudioTime) { if (backend) backend.post({ cmd: 'suppress', midi, until: untilAudioTime }); }
export function setSensitivity(s) { if (backend) backend.post({ cmd: 'sensitivity', value: s }); }

// Whatever the app itself plays through the speaker must not be heard as the person playing.
onAppSound((midi, until) => suppress(midi, until));

// ---- Calibration --------------------------------------------------------------------------------

/** Measures the room for `seconds`. Resolves {template, level, spectrum}. */
export function measureNoise(seconds = 1.5, onProgress) {
  return new Promise((resolve) => {
    if (!backend) { resolve(null); return; }
    pendingNoise = { resolve, onProgress };
    backend.post({ cmd: 'measureNoise', seconds });
  });
}

/**
 * Waits for one key to be played and records it. Resolves {template, match} or null on cancel.
 * onStatus('waiting' | 'recording' | 'rejected' | 'done', heardMidi) — 'rejected' means a sound came
 * that was not the key asked for (heardMidi: the key it sounded like, or null for noise); it keeps
 * listening. Pass {target} to have it checked, {force: true} to take the next strike as it is.
 */
export function recordKey(noise, onStatus, { target = null, force = false } = {}) {
  const p = new Promise((resolve) => {
    if (!backend) { resolve(null); return; }
    pendingKey = { resolve, onStatus };
    backend.post({ cmd: 'recordKey', noise, target, force });
  });
  p.cancel = () => { const k = pendingKey; pendingKey = null; cancelCalibrationHook(); k?.resolve(null); };
  return p;
}

/** Starts a calibration run, optionally resuming with keys already recorded ({midi: packed}). */
export function beginCalibration(templates = {}) { if (backend) backend.post({ cmd: 'calBegin', templates }); }
/** Forgets one key recorded in this run (to record it again). */
export function forgetCalibrationKey(midi) { if (backend) backend.post({ cmd: 'calForget', midi }); }

export function cancelCalibrationHook() { if (backend) backend.post({ cmd: 'cancel' }); }

/** Saves a finished calibration: {templates: {midi: Float32Array}, noise, range}. */
export function saveCalibration({ templates, noise, range }) {
  const packed = {};
  for (const [m, t] of Object.entries(templates)) packed[m] = packTemplate(t);
  store.set('calibration', {
    templates: packed,
    noise: noise ? packTemplate(noise.template) : null,
    noiseLevel: noise ? noise.level : 0,
    noiseSpectrum: noise ? Array.from(noise.spectrum, (v) => Number(v.toPrecision(3))) : null,
    range,
    date: Date.now(),
    sampleRate: audioContext().sampleRate,
  });
  reloadDetector();
}

export function clearCalibration() {
  store.remove('calibration');
  reloadDetector();
}
