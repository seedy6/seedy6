// Calibration: teach the detector what your keyboard sounds like through this tablet's microphone.
//   1. keyboard size   2. a moment of quiet (room noise)   3. play the keys it asks for
//   4. try it out, adjust sensitivity, and (optionally) measure the timing delay

import { html, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { useApp, nav, updateSettings, KEYBOARD_SIZES, refreshProfile } from '../app.js';
import * as mic from '../audio/mic.js';
import * as audio from '../audio/engine.js';
import { onInput, getLatency } from '../input.js';
import { noteName } from '../music/theory.js';
import { packTemplate, unpackTemplate } from '../audio/dsp.js';
import { store } from '../store.js';
import { KeyboardStrip } from '../ui/keyboard-strip.js';
import { IconButton, Segmented, Speech, Ring, toast } from '../ui/components.js';
import { unlock, profiles } from '../game/progress.js';

const DONE_COLOR = '#86efac';
const TARGET_COLOR = '#fbbf24';
const AUTO_ADVANCE_MS = 250;

/** The keys to record, left to right: every key, or (quick) every third one. */
function keyList(range, method) {
  const list = [];
  for (let m = range[0]; m <= range[1]; m++) if (method === 'full' || (m - range[0]) % 3 === 0 || m === range[1]) list.push(m);
  return list;
}

export function Calibrate() {
  const { profile: p, settings } = useApp();
  const kids = p.mode === 'kids';
  const draft = store.get('calibrationDraft', null);
  const [stage, setStage] = useState('intro');
  const [size, setSize] = useState(draft?.size || settings.keyboardSize || 61);
  const [method, setMethod] = useState(draft?.method || 'full');
  const [progress, setProgress] = useState(0);
  const [keys, setKeys] = useState([]);
  const [idx, setIdx] = useState(0);
  const [status, setStatus] = useState({ kind: 'waiting' });
  const [rejects, setRejects] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  const templates = useRef({});
  const pending = useRef(null);
  const keysRef = useRef([]);
  const idxRef = useRef(0);
  const noiseRef = useRef(null);
  const stageRef = useRef('intro');
  const advanceTimer = useRef(null);
  stageRef.current = stage;
  const range = KEYBOARD_SIZES[size];
  const resumable = draft && draft.size === size && draft.method === method && Object.keys(draft.done || {}).length > 0;

  useEffect(() => () => {
    clearTimeout(advanceTimer.current);
    pending.current?.cancel?.();
    mic.cancelCalibrationHook();
    // Leaving part-way: keep what was recorded, both to use now and to continue later.
    if (stageRef.current === 'keys') savePartial();
  }, []);

  function saveDraft() {
    const done = {};
    for (const [m, t] of Object.entries(templates.current)) done[m] = packTemplate(t);
    store.set('calibrationDraft', { size, method, done, date: Date.now() });
  }

  function savePartial() {
    if (Object.keys(templates.current).length && noiseRef.current) {
      mic.saveCalibration({ templates: templates.current, noise: noiseRef.current, range: KEYBOARD_SIZES[size] });
    }
  }

  async function begin(resume) {
    updateSettings({ keyboardSize: size, keyRange: range, input: settings.input === 'touch' ? 'auto' : settings.input });
    const ok = await mic.startMic();
    if (!ok) { toast('The microphone is not available. Allow it in Android settings → Apps → Keyglow → Permissions.', 5000); return; }
    setStage('quiet');
    setProgress(0);
    await new Promise((r) => setTimeout(r, 400));
    const n = await mic.measureNoise(1.5, setProgress);
    if (!n) { setStage('intro'); return; }
    noiseRef.current = n;
    const list = keyList(range, method);
    templates.current = {};
    let start = 0;
    if (resume && draft) {
      for (const [m, t] of Object.entries(draft.done || {})) templates.current[m] = unpackTemplate(t);
      start = list.findIndex((m) => !templates.current[m]);
      if (start < 0) start = list.length - 1;
    } else store.remove('calibrationDraft');
    mic.beginCalibration(resume && draft ? draft.done : {});
    setKeys(list);
    keysRef.current = list;
    idxRef.current = start;
    setIdx(start);
    setDoneCount(Object.keys(templates.current).length);
    setStage('keys');
    listenFor(list[start]);
  }

  function listenFor(midi, force = false) {
    pending.current?.cancel?.();
    setStatus({ kind: 'waiting' });
    if (!force) setRejects(0);
    const job = mic.recordKey(noiseRef.current, (st, heard) => {
      if (st === 'rejected') { setRejects((r) => r + 1); setStatus({ kind: 'rejected', heard }); }
      else if (st === 'recording') setStatus({ kind: 'recording' });
    }, { target: midi, force });
    pending.current = job;
    job.then((r) => {
      if (!r || pending.current !== job) return;
      pending.current = null;
      templates.current[midi] = r.template;
      setDoneCount(Object.keys(templates.current).length);
      saveDraft();
      setStatus({ kind: 'done' });
      audio.sfx.tap();
      advanceTimer.current = setTimeout(() => goTo(idxRef.current + 1), AUTO_ADVANCE_MS);
    });
  }

  function goTo(i) {
    clearTimeout(advanceTimer.current);
    const list = keysRef.current;
    if (i >= list.length) { finish(); return; }
    i = Math.max(0, i);
    idxRef.current = i;
    setIdx(i);
    listenFor(list[i]);
  }

  function back() {
    const i = Math.max(0, idxRef.current - 1);
    const m = keysRef.current[i];
    delete templates.current[m];
    mic.forgetCalibrationKey(m);
    setDoneCount(Object.keys(templates.current).length);
    goTo(i);
  }

  function skip() { goTo(idxRef.current + 1); }

  function later() {
    saveDraft();
    savePartial();
    stageRef.current = 'paused';
    toast(`Saved ${Object.keys(templates.current).length} keys — you can carry on later`);
    nav.back();
  }

  function finish() {
    pending.current?.cancel?.();
    mic.saveCalibration({ templates: templates.current, noise: noiseRef.current, range });
    store.remove('calibrationDraft');
    const prof = profiles.current();
    if (prof) { unlock(prof, 'calibrated'); profiles.save(prof); refreshProfile(); }
    audio.sfx.complete();
    setStage('test');
  }

  const target = keys[idx];
  const marks = new Map();
  for (const m of Object.keys(templates.current)) marks.set(Number(m), DONE_COLOR);
  if (target != null && !templates.current[target]) marks.set(target, TARGET_COLOR);
  const upcoming = keys.slice(idx + 1, idx + 4);
  const secs = method === 'full' ? range[1] - range[0] + 1 : Math.ceil((range[1] - range[0] + 1) / 3);
  const statusText = !target ? '' : status.kind === 'recording' ? (kids ? 'Listening… 🎵' : 'Got the strike — listening…')
    : status.kind === 'done' ? 'Got it ✓'
    : status.kind === 'rejected' ? (status.heard != null && status.heard !== target ? `That sounded like ${noteName(status.heard)} — play ${noteName(target)}, the glowing key` : `That didn’t sound like ${noteName(target)} — play the glowing key`)
    : (kids ? 'Play the glowing key once!' : 'Play it once — the next key lights up by itself');

  return html`<div class="screen scroll">
    <div class="topbar"><${IconButton} icon="back" title="Back" onClick=${() => nav.back()} /><h1>${kids ? 'Teach me your piano' : 'Calibrate'}</h1></div>
    <div class="page" style="max-width:1100px">
      ${stage === 'intro' ? html`
        ${kids ? html`<${Speech}>Let me listen to your piano so I can hear every note you play! 🎧</${Speech}>` : html`<p class="muted" style="font-size:18px">Keyglow hears your keyboard through the tablet’s microphone. Calibration records what each key sounds like in your room, so detection is fast and accurate. You play the keys from left to right, one after another.</p>`}
        ${resumable ? html`<div class="card pad row" style="margin-top:20px;gap:18px">
          <${Ring} value=${Object.keys(draft.done).length / keyList(range, method).length} size=${72} stroke=${8}><div style="font-size:15px">${Object.keys(draft.done).length}</div></${Ring}>
          <div class="grow" style="flex:1"><div style="font-weight:700;font-size:19px">Carry on where you left off</div><div class="muted">${Object.keys(draft.done).length} of ${keyList(range, method).length} keys done</div></div>
          <button class="btn ghost" onClick=${() => begin(false)}>Start over</button>
          <button class="btn" onClick=${() => begin(true)}>Continue</button>
        </div>` : null}
        <div class="card pad" style="margin-top:20px">
          <div class="field"><div class="lbl">How many keys does your keyboard have?</div>
            <div class="row wrap">${Object.keys(KEYBOARD_SIZES).map((k) => html`<button class=${'chip' + (Number(k) === size ? ' on' : '')} onClick=${() => setSize(Number(k))}>${k} keys</button>`)}</div>
            <div class="muted" style="margin-top:8px;font-size:14px">From ${noteName(range[0])} to ${noteName(range[1])}. Not sure? Count the white keys: 36 white = 61 keys, 52 white = 88 keys.</div>
          </div>
          <div class="field"><div class="lbl">Method</div>
            <${Segmented} value=${method} onChange=${setMethod} options=${[{ value: 'full', label: `Every key (${range[1] - range[0] + 1}) · best` }, { value: 'quick', label: `Quick (${keyList(range, 'quick').length} keys)` }]} />
            <div class="muted" style="margin-top:8px;font-size:14px">About ${Math.max(1, Math.round((secs * 1.1) / 60))} minute${secs * 1.1 >= 90 ? 's' : ''}. You can stop part-way and carry on later.</div>
          </div>
          <ul class="muted" style="line-height:1.8;font-size:16px">
            <li>Put the tablet near the keyboard’s speakers, screen facing you.</li>
            <li>Use the sound you will play with (piano is best), at a normal volume.</li>
            <li>Start at the lowest key and work up: play the glowing key once, and the next one lights up by itself.</li>
            <li>Talking or a TV in the background is fine — sounds that are not the glowing key are ignored.</li>
            <li>Have a USB MIDI cable? Plug it in instead — it needs no calibration.</li>
          </ul>
          <div class="row" style="justify-content:flex-end"><button class="btn big" onClick=${() => begin(false)}>🎙️ ${resumable ? 'Start over' : 'Start'}</button></div>
        </div>` : null}

      ${stage === 'quiet' ? html`<div class="card pad center" style="margin-top:40px">
        <h2>${kids ? 'Shhh… quiet as a mouse 🐭' : 'One second of quiet'}</h2>
        <p class="muted">Listening to the room on its own, so it can be ignored later.</p>
        <div class="progress" style="max-width:420px;margin:20px auto"><div style=${{ width: progress * 100 + '%' }}></div></div>
      </div>` : null}

      ${stage === 'keys' && target != null ? html`<div class="card pad cal-card">
        <${Ring} value=${doneCount / keys.length} size=${104} stroke=${10}><div style="font-size:20px">${doneCount}<span class="muted" style="font-size:13px">/${keys.length}</span></div></${Ring}>
        <div class="cal-now">
          <div class="eyebrow">Play</div>
          <div class=${'cal-note' + (status.kind === 'done' ? ' ok' : status.kind === 'rejected' ? ' no' : '')} key=${target}>${noteName(target)}</div>
          <div class=${'cal-status' + (status.kind === 'rejected' ? ' warn' : '')}>${statusText}</div>
        </div>
        <div class="cal-next">
          <div class="eyebrow">Then</div>
          ${upcoming.length ? upcoming.map((m) => html`<div>${noteName(m)}</div>`) : html`<div>Done!</div>`}
        </div>
      </div>
      <div style="margin-top:16px"><${KeyboardStrip} range=${range} highlight=${[target]} marks=${marks} mode=${p.mode} height=${170} touch=${false} labels="c-only" /></div>
      <div class="row wrap" style="justify-content:center;margin-top:16px;gap:10px">
        <button class="btn ghost small" disabled=${idx === 0} onClick=${back}>← Redo the last key</button>
        <button class="btn ghost small" onClick=${skip}>Skip this key</button>
        ${rejects >= 2 ? html`<button class="btn small blue" onClick=${() => listenFor(target, true)}>It was the right key — record it anyway</button>` : null}
        <button class="btn ghost small" onClick=${later}>Pause — finish later</button>
      </div>` : null}

      ${stage === 'test' ? html`<${MicTest} kids=${kids} range=${range} />` : null}
      ${stage === 'intro' ? html`<div class="row" style="margin-top:24px"><button class="btn ghost small" onClick=${() => setStage('test')}>Test the microphone without calibrating</button>
        ${mic.calibration() ? html`<button class="btn ghost small" onClick=${() => { mic.clearCalibration(); store.remove('calibrationDraft'); toast('Calibration cleared'); }}>Clear calibration</button>` : null}</div>` : null}
    </div>
  </div>`;
}

/** Live check: what the detector hears, sensitivity, and a timing test. */
function MicTest({ kids, range }) {
  const { settings } = useApp();
  const [heard, setHeard] = useState([]);
  const [level, setLevel] = useState(0);
  const [sens, setSens] = useState(settings.micSensitivity);
  const [latency, setLatencyState] = useState(null);
  useEffect(() => {
    mic.startMic();
    const off = onInput((ev) => { if (ev.type === 'on' && ev.source === 'mic') setHeard((h) => [noteName(ev.midi), ...h].slice(0, 12)); });
    const offL = mic.onMicLevels((l) => setLevel(Math.min(1, Math.sqrt(l.rms) * 4)));
    return () => { off(); offL(); };
  }, []);
  async function timing() {
    await audio.resumeAudio();
    const c = audio.audioContext();
    const beat = 60 / 90;
    const start = c.currentTime + 0.6;
    const clicks = [];
    const outLat = (c.outputLatency || c.baseLatency || 0) * 1000;
    for (let i = 0; i < 12; i++) {
      audio.click(i % 4 === 0, start + i * beat);
      if (i >= 4) clicks.push(performance.now() + (start + i * beat - c.currentTime) * 1000 + outLat);
    }
    setLatencyState('listening');
    const raw = [];
    const off = onInput((ev) => { if (ev.type === 'on' && ev.source === 'mic') raw.push(ev.at + getLatency('mic')); });
    setTimeout(() => {
      off();
      const offsets = clicks.map((ct) => {
        let best = null;
        for (const r of raw) if (best == null || Math.abs(r - ct) < Math.abs(best - ct)) best = r;
        return best == null ? null : best - ct;
      }).filter((d) => d != null && d > -150 && d < 400).sort((a, b) => a - b);
      if (offsets.length < 4) { setLatencyState('failed'); return; }
      const median = Math.round(offsets[Math.floor(offsets.length / 2)]);
      updateSettings({ micLatency: Math.max(0, median) });
      setLatencyState(median);
    }, (0.6 + 12 * beat + 0.8) * 1000);
  }
  return html`<div class="card pad">
    <h2 style="margin-top:0">${kids ? 'Play something! 🎹' : 'Try it out'}</h2>
    <p class="muted">Play single notes and chords. The keys below light up with what Keyglow hears.</p>
    <div class="row"><span class="muted" style="width:90px">Input level</span><div class="meter" style="flex:1"><div style=${{ width: level * 100 + '%' }}></div></div></div>
    <div style="margin:16px 0;min-height:40px;font-size:22px;font-weight:700">${heard.join('  ')}</div>
    <${KeyboardStrip} range=${range} mode=${kids ? 'kids' : 'adult'} height=${160} touch=${false} labels="c-only" />
    <div class="set-row" style="padding:16px 0">
      <div class="grow"><div class="st">Sensitivity</div><div class="sd">Higher hears quiet notes; lower ignores noise and talking.</div></div>
      <input type="range" min="0.5" max="2" step="0.1" value=${sens} onInput=${(e) => { const v = parseFloat(e.target.value); setSens(v); updateSettings({ micSensitivity: v }); mic.reloadDetector(); }} />
      <b style="width:40px">${sens.toFixed(1)}</b>
    </div>
    <div class="set-row" style="padding:16px 0">
      <div class="grow"><div class="st">Timing check</div><div class="sd">After 4 count-in clicks, play middle C on each of the next 8 clicks. Used for Play-mode scoring. Now: ${settings.micLatency} ms.</div></div>
      <button class="btn small" onClick=${timing} disabled=${latency === 'listening'}>${latency === 'listening' ? 'Listening…' : 'Start'}</button>
    </div>
    ${typeof latency === 'number' ? html`<p style="color:var(--good)">Measured delay: ${latency} ms — saved.</p>` : latency === 'failed' ? html`<p style="color:var(--bad)">Did not catch enough notes. Try again, a little louder.</p>` : null}
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" onClick=${() => nav.back()}>Done</button></div>
  </div>`;
}
