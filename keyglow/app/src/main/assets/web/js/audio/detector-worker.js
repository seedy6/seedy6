// Web Worker: receives microphone hops straight from the audio thread and runs the detector.
import { DetectorCore } from './detector-core.js';

let core = null;
let win = null;

function onAudio(e) {
  if (!core) return;
  const { samples, end } = e.data;
  const n = win.length, hop = samples.length;
  win.copyWithin(0, hop);
  win.set(samples, n - hop);
  core.feed(win, end / core.sampleRate, 0);
}

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.cmd === 'init') {
    core = new DetectorCore(msg.sampleRate, (m) => self.postMessage(m));
    win = new Float32Array(core.windowSize);
    if (msg.cfg) core.configure(msg.cfg);
    msg.port.onmessage = onAudio;
    self.postMessage({ type: 'started', windowSize: core.windowSize });
  } else if (core) core.command(msg);
};
self.postMessage({ type: 'ready' });
