// First-run sound check: choose how you will play, prove the app can hear the keyboard, then offer
// the one-minute calibration. Also reachable later from Settings.

import { html, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { useApp, nav, updateSettings } from '../app.js';
import { store } from '../store.js';
import * as mic from '../audio/mic.js';
import * as audio from '../audio/engine.js';
import { onInput, midiDevices, onMidiDevices } from '../input.js';
import { noteName } from '../music/theory.js';
import { Logo, Mascot, Icon, TileIcon } from '../ui/components.js';
import { KeyboardStrip } from '../ui/keyboard-strip.js';

export function Setup() {
  const { profile: p } = useApp();
  const kids = p?.mode === 'kids';
  const [step, setStep] = useState('how'); // how | listen | midi | done
  const [devices, setDevices] = useState(midiDevices());
  const [state, setState] = useState(mic.micState());
  const [heard, setHeard] = useState([]);
  const [last, setLast] = useState(null);
  const meter = useRef();

  useEffect(() => {
    const offD = onMidiDevices(setDevices);
    const offS = mic.onMicState(setState);
    const offL = mic.onMicLevels((l) => { if (meter.current) meter.current.style.width = Math.min(100, Math.sqrt(l.rms) * 400) + '%'; });
    const offI = onInput((ev) => {
      if (ev.type !== 'on' || (ev.source !== 'mic' && ev.source !== 'midi')) return;
      setLast(ev.midi);
      setHeard((h) => (h.length < 3 ? [...h, ev.midi] : h));
    });
    return () => { offD(); offS(); offL(); offI(); };
  }, []);

  useEffect(() => {
    if (heard.length === 3 && (step === 'listen' || step === 'midi')) { audio.sfx.complete(); setTimeout(() => setStep('done'), 700); }
  }, [heard.length]);

  const finish = (calibrate) => {
    store.set('setupDone', true);
    nav.reset('home', { first: true });
    if (calibrate) nav.go('calibrate');
  };
  const chooseMic = async () => {
    updateSettings({ input: 'auto' });
    setHeard([]); setLast(null);
    setStep('listen');
    await mic.startMic();
  };
  const chooseMidi = () => { updateSettings({ input: 'auto' }); setHeard([]); setLast(null); setStep('midi'); };
  const chooseTouch = () => { updateSettings({ input: 'touch' }); mic.stopMic(); finish(false); };

  const dots = html`<div class="check-dots">${[0, 1, 2].map((i) => html`<i class=${heard.length > i ? 'on' : ''}>${heard.length > i ? html`<${Icon} name="check" size=${22} stroke=${3} />` : i + 1}</i>`)}</div>`;

  return html`<div class="screen scroll"><div class="welcome" style="gap:16px">
    <div class="logo-row"><${Logo} size=${44} /><div class="logo-word" style="font-size:34px">Keyglow</div></div>

    ${step === 'how' ? html`
      ${kids ? html`<${Mascot} size=${90} />` : null}
      <h2 style="margin:6px 0 0;font-size:30px">${kids ? 'How will you play?' : 'How will you play?'}</h2>
      <div class="tagline" style="margin-bottom:10px">${kids ? 'Pick one — you can change it any time.' : 'Keyglow needs to hear your keyboard. You can change this any time in Settings.'}</div>
      <div class="setup-cards">
        <button class="card setup-card tap" onClick=${chooseMic}>
          <${TileIcon} name="mic" color="#4ade80" size=${64} />
          <div><div class="tt">A keyboard or piano next to the tablet</div><div class="td">The tablet listens through its microphone. Works with any keyboard or acoustic piano.</div></div>
          <span class="pill">Most people</span>
        </button>
        <button class="card setup-card tap" onClick=${chooseMidi}>
          <${TileIcon} name="wave" color="#818cf8" size=${64} />
          <div><div class="tt">A keyboard on a USB or Bluetooth MIDI cable</div><div class="td">${devices.length ? `Connected: ${devices.join(', ')}` : 'Exact, with no listening needed. Plug it into the tablet.'}</div></div>
        </button>
        <button class="card setup-card tap" onClick=${chooseTouch}>
          <${TileIcon} name="sparkles" color="#f472b6" size=${64} />
          <div><div class="tt">Just the screen for now</div><div class="td">Tap the keys on the tablet. Good for a first look.</div></div>
        </button>
      </div>` : null}

    ${step === 'listen' ? html`
      <h2 style="margin:6px 0 0;font-size:30px">${kids ? 'Play three notes! 🎹' : 'Play any three notes'}</h2>
      ${state === 'denied' || state === 'error' ? html`
        <div class="card pad" style="max-width:560px;text-align:center">
          <p style="font-size:18px">${state === 'denied' ? 'The microphone is blocked. Allow it for Keyglow in Android Settings → Apps → Keyglow → Permissions, then try again.' : 'No microphone was found on this device.'}</p>
          <div class="row" style="justify-content:center"><button class="btn ghost" onClick=${chooseTouch}>Use the screen instead</button><button class="btn" onClick=${chooseMic}>Try again</button></div>
        </div>` : html`
        <div class="tagline" style="margin-bottom:4px">${kids ? 'Any keys you like. I’m listening…' : 'Put the tablet near the keyboard’s speakers and play, one key at a time.'}</div>
        <div class="heard-note">${last != null ? noteName(last) : '♪'}</div>
        ${dots}
        <div class="meter" style="width:min(420px,80vw)"><div ref=${meter} style="width:0%"></div></div>
        <div class="muted" style="font-size:14px">${state === 'on' ? 'Microphone on' : 'Starting the microphone…'} · Nothing lighting up? Turn the keyboard up a little.</div>
        <div style="width:min(900px,100%)"><${KeyboardStrip} range=${[48, 84]} mode=${p?.mode} height=${150} touch=${false} labels="c-only" /></div>
        <button class="btn ghost small" onClick=${() => setStep('how')}>Back</button>`}` : null}

    ${step === 'midi' ? html`
      <h2 style="margin:6px 0 0;font-size:30px">${devices.length ? 'Play any three notes' : 'Plug in your keyboard'}</h2>
      <div class="tagline" style="margin-bottom:4px">${devices.length ? `Connected: ${devices.join(', ')}` : 'Use a USB cable (and an adapter if the tablet needs one). It appears here as soon as it is connected.'}</div>
      <div class="heard-note">${last != null ? noteName(last) : '🔌'}</div>
      ${dots}
      <div style="width:min(900px,100%)"><${KeyboardStrip} range=${[48, 84]} mode=${p?.mode} height=${150} touch=${false} labels="c-only" /></div>
      <div class="row"><button class="btn ghost small" onClick=${() => setStep('how')}>Back</button><button class="btn ghost small" onClick=${() => finish(false)}>Skip for now</button></div>` : null}

    ${step === 'done' ? html`
      ${kids ? html`<${Mascot} size=${110} mood="wow" />` : html`<div class="big-check"><${Icon} name="check" size=${54} stroke=${3} /></div>`}
      <h2 style="margin:6px 0 0;font-size:32px">${kids ? 'I can hear you! 🎉' : 'I can hear you'}</h2>
      ${state === 'on' ? html`
        <div class="tagline" style="max-width:620px;text-align:center;margin-bottom:8px">${kids
          ? 'One more thing: let me learn the sound of YOUR piano. It takes one minute and makes me much better at listening.'
          : 'One more step, and it is worth it: a one-minute calibration teaches Keyglow the sound of your own keyboard in this room. In testing it roughly halves mistakes on electric-piano sounds.'}</div>
        <div class="row"><button class="btn ghost" onClick=${() => finish(false)}>Later</button><button class="btn big" onClick=${() => finish(true)}>🎙️ Calibrate now</button></div>`
        : html`<div class="tagline">You are all set.</div><button class="btn big" onClick=${() => finish(false)}>Let’s play</button>`}` : null}
  </div></div>`;
}
