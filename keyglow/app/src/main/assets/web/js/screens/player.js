// The play screen: falling notes onto a glowing keyboard, an optional sheet-music strip, and a
// deliberately quiet top bar — title, progress, score, play/pause. Everything else (mode, hands,
// speed, looping, metronome…) lives on the start card and in a slide-in options panel.
// Used for songs and exercises, and inside lessons (embedded).

import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact-htm.js';
import { useApp, nav, onBack, ensureListening, effectiveInput, refreshProfile, updateSettings } from '../app.js';
import { compileSong } from '../music/notation.js';
import { fitRange, noteName } from '../music/theory.js';
import { songById } from '../music/songs.js';
import { Session } from '../game/session.js';
import { recordResult, addPractice, profiles } from '../game/progress.js';
import { Waterfall, attachTouch } from '../ui/piano.js';
import { IconButton, Icon, Segmented, Switch, Modal, Confetti, Mascot, toast } from '../ui/components.js';
import * as audio from '../audio/engine.js';
import * as mic from '../audio/mic.js';
import { onInput, releaseAll } from '../input.js';
import { library } from '../store.js';

const HAND_LABEL = { R: 'right hand', L: 'left hand' };
const MODE_LABEL = { wait: 'Learn', play: 'Play', listen: 'Listen' };

/**
 * props: song, hands, mode, tempo, loopBars [from, to], trainer, embedded, title, subtitle,
 *        onFinish(results, ctx), onExit()
 */
export function PlayerView(props) {
  const { profile: p, settings } = useApp();
  const kids = p?.mode === 'kids';
  const chart = useMemo(() => compileSong(props.song), [props.song]);
  const available = chart.hands;
  const barLen = chart.beat * chart.beatsPerBar;
  const barCount = Math.max(1, Math.ceil((chart.length - 1e-6) / barLen));
  const [mode, setMode] = useState(props.mode || 'wait');
  const [hands, setHands] = useState(() => {
    const h = (props.hands || available).filter((x) => available.includes(x));
    return h.length ? h : available;
  });
  const [tempo, setTempo] = useState(props.tempo || (kids ? 0.85 : 1));
  const [phase, setPhase] = useState('ready'); // ready | running | paused | done
  const [hud, setHud] = useState({ score: 0, combo: 0, acc: 1, waiting: false, label: '', progress: 0 });
  const [loopBars, setLoopBars] = useState(props.loopBars || null);
  const [trainer, setTrainer] = useState(!!props.trainer);
  const [metro, setMetro] = useState(settings.metronome);
  const [staff, setStaff] = useState(settings.staff ?? !kids);
  const [options, setOptions] = useState(false);
  const [count, setCount] = useState(null);
  const [original, setOriginal] = useState(null); // HTMLAudioElement for imported songs
  const [useOriginal, setUseOriginal] = useState(false);
  const [inputState, setInputState] = useState(mic.micState());

  const canvasRef = useRef();
  const stageRef = useRef();
  const micDot = useRef();
  const wf = useRef(null);
  const sess = useRef(null);
  const pressed = useRef(new Map());
  const lastJudge = useRef(new Map());
  const expected = useRef(new Set());
  const raf = useRef(0);
  const lastBeat = useRef(null);
  const origRef = useRef(null);
  origRef.current = original;
  const countRef = useRef(null);
  const live = useRef({});
  live.current = { mode, hands, tempo, metro, loopBars, trainer, useOriginal, staff };

  const range = useMemo(() => fitRange(chart.lo, chart.hi, { minWhite: kids ? 15 : 22, margin: 2 }), [chart]);
  const loopRange = (lb) => (lb ? [lb[0] * barLen, Math.min(chart.length, (lb[1] + 1) * barLen)] : null);

  // ---- Set up canvas, input and the frame loop -------------------------------------------------------
  useEffect(() => {
    const w = new Waterfall(canvasRef.current, {
      mode: p?.mode, range, labels: settings.labels, showFingers: settings.showFingers, secondsVisible: settings.noteSpeed,
    });
    wf.current = w;
    const ro = new ResizeObserver(() => w.resize());
    ro.observe(stageRef.current);
    const detachTouch = attachTouch(canvasRef.current, () => ({ layout: w.layout, top: w.kbTop, height: w.kbH }));
    const offInput = onInput((ev) => {
      if (ev.type === 'on') pressed.current.set(ev.midi, ev.source);
      else pressed.current.delete(ev.midi);
      if (ev.type === 'on' && ev.source === 'mic' && micDot.current) {
        micDot.current.classList.remove('heard');
        void micDot.current.offsetWidth;
        micDot.current.classList.add('heard');
      }
      if (sess.current && sess.current.running) sess.current.input(ev);
    });
    const offMic = mic.onMicState(setInputState);
    const offLevels = mic.onMicLevels((l) => {
      if (micDot.current) micDot.current.style.setProperty('--lvl', Math.min(1, Math.sqrt(l.rms) * 3).toFixed(2));
    });
    ensureListening();
    mic.setExpected([]);
    audio.loadPiano();
    if (props.song.audioId) {
      library.getAudio(props.song.audioId).then((blob) => {
        if (!blob) return;
        const a = new Audio(URL.createObjectURL(blob));
        a.preservesPitch = true;
        a.preload = 'auto';
        setOriginal(a);
      });
    }
    const onPause = () => pause();
    window.addEventListener('kg-pause', onPause);

    const frame = () => {
      raf.current = requestAnimationFrame(frame);
      const now = performance.now();
      const s = sess.current;
      if (s && s.running) s.update(now);
      const t = s ? s.time : -2;
      // Metronome and count-in clicks on each beat.
      if (s && s.running && !s.waiting) {
        const beatIdx = Math.floor(t / chart.beat + 1e-6);
        if (lastBeat.current !== beatIdx) {
          lastBeat.current = beatIdx;
          const inBar = ((beatIdx % chart.beatsPerBar) + chart.beatsPerBar) % chart.beatsPerBar;
          if (t < 0 && settings.countIn && t > -chart.beat * chart.beatsPerBar - 0.01) {
            audio.click(inBar === 0);
            countRef.current = String(-beatIdx);
            setCount(countRef.current);
          } else if (t >= 0 && live.current.metro && live.current.mode !== 'listen') audio.click(inBar === 0);
        }
      }
      if (t >= 0 && countRef.current !== null) { countRef.current = null; setCount(null); }
      syncOriginal(s, t);
      const auto = new Map();
      if (s) {
        for (const n of chart.notes) {
          if (n.t > t) break;
          if (n.t + n.d > t && (!live.current.hands.includes(n.hand) || live.current.mode === 'listen')) auto.set(n.midi, true);
        }
      }
      w.draw({
        chart, time: t, noteState: s?.state, hands: live.current.hands, mode: live.current.mode,
        pressed: pressed.current, auto, expect: live.current.mode === 'listen' ? null : expected.current,
        waiting: s?.waiting, loop: s ? s.loop : loopRange(live.current.loopBars), tempo: live.current.tempo, staff: live.current.staff,
        colorForPress: (m) => {
          const j = lastJudge.current.get(m);
          if (j && now - j.at < 600) return j.grade === 'wrong' ? w.pal.wrong : w.pal.hit;
          return w.pal.R[0];
        },
      });
    };
    raf.current = requestAnimationFrame(frame);
    const hudTimer = setInterval(() => {
      const s = sess.current;
      if (!s) return;
      const step = s.currentStep;
      setHud({
        score: s.score, combo: s.combo, acc: s.liveAccuracy(), waiting: s.waiting,
        progress: Math.max(0, Math.min(1, s.time / chart.length)),
        label: s.waiting && step ? step.notes.filter((n) => !s.stepHits.has(n.id)).map((n) => noteName(n.midi, { octave: false })).join(' + ') : '',
      });
    }, 120);
    return () => {
      cancelAnimationFrame(raf.current);
      clearInterval(hudTimer);
      ro.disconnect();
      detachTouch();
      offInput();
      offMic();
      offLevels();
      window.removeEventListener('kg-pause', onPause);
      audio.allNotesOff();
      releaseAll();
      mic.setExpected(null);
      if (origRef.current) origRef.current.pause();
      // Looping practice never "finishes", so give credit for the time when leaving.
      const s = sess.current;
      const prof = profiles.current();
      if (s && !s.finished && s.mode !== 'listen' && s.activeMs > 15000 && prof) {
        addPractice(prof, s.activeMs / 1000);
        profiles.save(prof);
        setTimeout(refreshProfile, 0);
      }
    };
  }, []);

  useEffect(() => () => { if (original) { original.pause(); URL.revokeObjectURL(original.src); } }, [original]);

  // Back: close the options, or pause first, then leave.
  useEffect(() => onBack(() => {
    if (options) { setOptions(false); return true; }
    if (phase === 'running') { pause(); return true; }
    return false;
  }), [phase, options]);

  function syncOriginal(s, t) {
    const a = origRef.current;
    if (!a) return;
    const shouldPlay = live.current.useOriginal && s && s.running && !s.waiting && t >= 0;
    if (!shouldPlay) { if (!a.paused) a.pause(); return; }
    a.playbackRate = live.current.tempo;
    if (Math.abs(a.currentTime - t) > 0.12) a.currentTime = Math.max(0, t);
    if (a.paused) a.play().catch(() => {});
  }

  function makeSession() {
    const w = wf.current;
    const lead = Math.max(settings.noteSpeed * 0.9, barLen * (settings.countIn ? 1 : 0.5));
    return new Session({
      chart, hands: live.current.hands, mode: live.current.mode, tempo: live.current.tempo,
      leadIn: lead, kids, loop: loopRange(live.current.loopBars),
      maxMistakesPerStep: effectiveInput() === 'mic' ? 1 : 2,
      hooks: {
        play: (n, delay, dur) => {
          if (live.current.useOriginal && origRef.current) return;
          audio.noteOn(n.midi, n.vel ?? 0.7, audio.audioContext().currentTime + delay, Math.max(0.15, dur));
        },
        judge: (j) => {
          w.judge(j);
          lastJudge.current.set(j.midi, { grade: j.grade, at: performance.now() });
          if (j.grade === 'wrong' && kids) audio.sfx.wrong();
        },
        expect: (midis) => { expected.current = new Set(midis); mic.setExpected(midis); },
        loop: ({ clean }) => {
          lastBeat.current = null;
          if (!live.current.trainer) return;
          if (clean && live.current.tempo < 1) {
            const v = Math.min(1, Math.round((live.current.tempo + 0.05) * 100) / 100);
            changeTempo(v);
            audio.sfx.good();
            toast(kids ? `Clean! Faster now: ${Math.round(v * 100)}% 🚀` : `Clean pass — speed up to ${Math.round(v * 100)}%`);
          } else if (clean) toast(kids ? 'Perfect at full speed! 🌟' : 'Clean at full speed');
        },
        finish: (res) => finished(res),
      },
    });
  }

  async function start() {
    await audio.resumeAudio();
    audio.loadPiano();
    ensureListening();
    lastJudge.current.clear();
    lastBeat.current = null;
    const s = makeSession();
    if (s.loop) s.seek(s.loop[0], performance.now(), Math.max(settings.noteSpeed * 0.8, chart.beat * 2));
    sess.current = s;
    window.__kgSession = s; // for automated tests
    s.start(performance.now());
    setOptions(false);
    setPhase('running');
  }

  function pause() {
    const s = sess.current;
    if (!s || !s.running) return;
    s.pause(performance.now());
    audio.allNotesOff();
    setPhase('paused');
  }

  function resume() {
    const s = sess.current;
    if (!s) return start();
    s.resume(performance.now());
    setOptions(false);
    setPhase('running');
  }

  function restart() {
    audio.allNotesOff();
    sess.current = null;
    setCount(null);
    start();
  }

  function backToReady() {
    sess.current = null;
    audio.allNotesOff();
    setCount(null);
    setPhase('ready');
  }

  function finished(res) {
    setPhase('done');
    setCount(null);
    audio.allNotesOff();
    if (origRef.current) origRef.current.pause();
    if (res.mode !== 'listen' && res.stars >= 1) audio.sfx.complete();
    props.onFinish && props.onFinish(res, { mode: live.current.mode, hands: live.current.hands, tempo: live.current.tempo });
  }

  function changeLoop(lb) {
    setLoopBars(lb);
    live.current.loopBars = lb;
    const s = sess.current;
    if (!s) return;
    s.loop = loopRange(lb);
    if (s.loop && (s.time < s.loop[0] - barLen || s.time >= s.loop[1])) s.seek(s.loop[0], performance.now(), s.mode === 'wait' ? 0 : chart.beat * 2);
  }

  function toggleLoop() {
    if (loopBars) { changeLoop(null); return; }
    const cur = sess.current ? Math.max(0, Math.floor(Math.max(0, sess.current.time) / barLen)) : 0;
    const from = Math.min(cur, barCount - 1), to = Math.min(cur + 1, barCount - 1);
    changeLoop([from, to]);
    toast(`Looping bars ${from + 1}–${to + 1}`);
  }

  function changeTempo(v) {
    setTempo(v);
    live.current.tempo = v;
    if (sess.current) sess.current.setTempo(v, performance.now());
  }

  function changeMode(m) { setMode(m); live.current.mode = m; backToReady(); }
  function changeHands(h) { setHands(h); live.current.hands = h; backToReady(); }

  function seekBar(e) {
    const s = sess.current;
    if (!s || s.finished) return;
    const r = e.currentTarget.getBoundingClientRect();
    const bar = Math.max(0, Math.min(barCount - 1, Math.floor(((e.clientX - r.left) / r.width) * barCount)));
    s.seek(bar * barLen, performance.now(), s.mode === 'wait' ? 0 : chart.beat * 2);
    lastBeat.current = null;
    audio.allNotesOff();
  }

  const modeOptions = ['wait', 'play', 'listen'].map((m) => ({ value: m, label: (kids ? { wait: '🐢 ', play: '⚡ ', listen: '👂 ' }[m] : '') + MODE_LABEL[m] }));
  const handOptions = available.length > 1
    ? [...available.map((h) => ({ value: h, label: kids ? (h === 'R' ? '🫱 Right' : '🫲 Left') : (h === 'R' ? 'Right' : 'Left') })), { value: 'both', label: 'Both' }]
    : null;
  const handValue = hands.length > 1 ? 'both' : hands[0];
  const setHandValue = (v) => changeHands(v === 'both' ? available : [v]);
  const exit = () => { audio.allNotesOff(); props.onExit ? props.onExit() : nav.back(); };
  const usingMic = effectiveInput() === 'mic';
  const lr = loopBars ? [loopBars[0] / barCount, (loopBars[1] + 1) / barCount] : null;
  const summary = [MODE_LABEL[mode], mode === 'listen' ? null : (hands.length > 1 ? 'both hands' : HAND_LABEL[hands[0]]), `${Math.round(tempo * 100)}%`].filter(Boolean).join(' · ');

  return html`<div class="player">
    <div class="player-bar">
      <${IconButton} icon="back" title="Back" onClick=${exit} />
      <div class="player-title">
        ${props.title || props.song.title}
        <div class="sub">${props.subtitle ? `${props.subtitle} · ` : ''}${summary}</div>
      </div>
      <div class="scrub" onClick=${seekBar} title="Tap to jump to a bar">
        <div class="scrub-track" style=${{ backgroundSize: `${100 / barCount}% 100%` }}>
          ${lr ? html`<div class="scrub-loop" style=${{ left: lr[0] * 100 + '%', width: (lr[1] - lr[0]) * 100 + '%' }}></div>` : null}
          <div class="scrub-fill" style=${{ width: hud.progress * 100 + '%' }}></div>
        </div>
      </div>
      ${mode !== 'listen' ? html`<div class="hud">
        <div><div class="v">${hud.score.toLocaleString()}</div><div class="k">Score</div></div>
        <div class="hide-sm"><div class="v" style=${hud.combo >= 10 ? 'color:#fbbf24' : ''}>${hud.combo}×</div><div class="k">Combo</div></div>
        <div><div class="v">${Math.round(hud.acc * 100)}%</div><div class="k">Accuracy</div></div>
      </div>` : null}
      ${usingMic ? html`<div class=${'mic-dot' + (inputState === 'on' ? ' on' : inputState === 'denied' || inputState === 'error' ? ' off' : '')} ref=${micDot} title="Microphone"><${Icon} name="mic" size=${18} /></div>` : null}
      <${IconButton} icon="loop" title="Loop" on=${!!loopBars} onClick=${toggleLoop} />
      <${IconButton} icon="sliders" title="Options" on=${options} onClick=${() => setOptions(!options)} />
      <${IconButton} icon="restart" title="Restart" onClick=${restart} />
      <${IconButton} icon=${phase === 'running' ? 'pause' : 'play'} title="Play / pause" onClick=${() => (phase === 'running' ? pause() : phase === 'paused' ? resume() : start())} />
    </div>
    <div class="stage" ref=${stageRef}>
      <canvas ref=${canvasRef}></canvas>
      <div class="overlay">
        ${count ? html`<div class="count-in" key=${count}>${count}</div>` : null}
        ${phase === 'ready' && !options ? html`<div class="tip-card ready-card">
          ${kids ? html`<div style="display:flex;justify-content:center"><${Mascot} size=${84} /></div>` : null}
          <h2>${props.title || props.song.title}</h2>
          ${props.embedded ? html`<p>${readyText(mode, hands, kids)}</p>` : html`
            <div class="ready-row"><${Segmented} value=${mode} onChange=${changeMode} options=${modeOptions} /></div>
            <p class="ready-hint">${readyText(mode, hands, kids)}</p>
            ${handOptions && mode !== 'listen' ? html`<div class="ready-row"><${Segmented} value=${handValue} onChange=${setHandValue} options=${handOptions} /></div>` : null}
            <div class="ready-row speed"><span>🐢</span><input type="range" min="0.4" max="1.25" step="0.05" value=${tempo} onInput=${(e) => changeTempo(parseFloat(e.target.value))} /><b>${Math.round(tempo * 100)}%</b></div>`}
          ${loopBars ? html`<p class="ready-hint">🔁 Looping bars ${loopBars[0] + 1}–${loopBars[1] + 1}${trainer ? ' · speeds up after each clean pass' : ''}</p>` : null}
          ${mode !== 'listen' ? html`<p class="ready-input">${inputText(inputState)}</p>` : null}
          <button class="btn big" onClick=${start}><${Icon} name="play" /> ${kids ? 'Start!' : 'Start'}</button>
        </div>` : null}
        ${phase === 'paused' && !options ? html`<div class="tip-card center">
          <h2>${kids ? 'Taking a break' : 'Paused'}</h2>
          <div class="row" style="justify-content:center;margin-top:18px;flex-wrap:wrap">
            <button class="btn ghost" onClick=${exit}>Exit</button>
            <button class="btn ghost" onClick=${() => setOptions(true)}>Options</button>
            <button class="btn ghost" onClick=${restart}>Restart</button>
            <button class="btn" onClick=${resume}>Resume</button>
          </div></div>` : null}
      </div>
      ${phase === 'running' && hud.waiting && mode === 'wait' && hud.label ? html`<div class="toast wait-toast">${kids ? '🎯 Play ' : 'Waiting for '}${hud.label}</div>` : null}
      ${options ? html`<div class="sheet-scrim" onClick=${() => setOptions(false)}></div>
        <div class="options">
          <div class="row"><h3 style="flex:1;margin:0">Options</h3><${IconButton} icon="close" title="Close" onClick=${() => setOptions(false)} /></div>
          ${props.embedded ? null : html`<div class="opt"><div class="lbl">Mode</div><${Segmented} value=${mode} onChange=${changeMode} options=${modeOptions} /></div>`}
          ${handOptions && !props.embedded ? html`<div class="opt"><div class="lbl">Hands</div><${Segmented} value=${handValue} onChange=${setHandValue} options=${handOptions} /></div>` : null}
          <div class="opt"><div class="lbl">Speed · ${Math.round(tempo * 100)}%</div>
            <input type="range" min="0.4" max="1.25" step="0.05" value=${tempo} onInput=${(e) => changeTempo(parseFloat(e.target.value))} />
            <div class="row" style="margin-top:8px">${[0.5, 0.75, 1].map((v) => html`<button class=${'chip small' + (Math.abs(tempo - v) < 0.01 ? ' on' : '')} onClick=${() => changeTempo(v)}>${v * 100}%</button>`)}</div>
          </div>
          <div class="opt">
            <div class="row"><div class="grow"><div class="st">Loop a section</div>${loopBars ? null : html`<div class="sd">Repeat a few bars until they are easy.</div>`}</div><${Switch} on=${!!loopBars} onChange=${toggleLoop} /></div>
            ${loopBars ? html`
              <div class="row stepper-row">
                <span>Bars</span><${Stepper} value=${loopBars[0] + 1} min=${1} max=${loopBars[1] + 1} onChange=${(v) => changeLoop([v - 1, loopBars[1]])} />
                <span>to</span><${Stepper} value=${loopBars[1] + 1} min=${loopBars[0] + 1} max=${barCount} onChange=${(v) => changeLoop([loopBars[0], v - 1])} />
              </div>
              <div class="row" style="margin-top:12px"><div class="grow"><div class="st">Speed trainer</div><div class="sd">Start slow; each clean pass goes 5% faster.</div></div>
                <${Switch} on=${trainer} onChange=${(v) => { setTrainer(v); if (v && tempo > 0.7) changeTempo(0.7); }} /></div>` : null}
          </div>
          <div class="opt row"><div class="grow"><div class="st">Sheet music</div><div class="sd">Show the notes on a staff above the keys.</div></div>
            <${Switch} on=${staff} onChange=${(v) => { setStaff(v); updateSettings({ staff: v }); }} /></div>
          <div class="opt row"><div class="grow"><div class="st">Metronome</div></div><${Switch} on=${metro} onChange=${setMetro} /></div>
          ${original ? html`<div class="opt row"><div class="grow"><div class="st">Original recording</div><div class="sd">Play along with the track you imported.</div></div><${Switch} on=${useOriginal} onChange=${setUseOriginal} /></div>` : null}
          <button class="btn" style="width:100%;margin-top:6px" onClick=${() => (phase === 'paused' ? resume() : phase === 'ready' ? start() : setOptions(false))}>${phase === 'running' ? 'Done' : phase === 'paused' ? 'Resume' : 'Start'}</button>
        </div>` : null}
    </div>
  </div>`;
}

function Stepper({ value, min, max, onChange }) {
  return html`<div class="stepper">
    <button disabled=${value <= min} onClick=${() => onChange(value - 1)}>−</button><b>${value}</b><button disabled=${value >= max} onClick=${() => onChange(value + 1)}>+</button>
  </div>`;
}

function readyText(mode, hands, kids) {
  const handText = hands.length > 1 ? 'both hands' : `your ${hands[0] === 'R' ? 'right' : 'left'} hand`;
  if (mode === 'wait') return kids ? `The music waits for you. Play each glowing key with ${handText}!` : `The music waits until you play each note. You play ${handText}.`;
  if (mode === 'play') return kids ? `The music keeps going — play in time with ${handText} to score big!` : `Keep time: every note is scored Perfect, Great or Good. You play ${handText}.`;
  return 'Sit back and hear how it goes.';
}

function inputText(inputState) {
  const inp = effectiveInput();
  if (inp === 'midi') return '🎹 Listening to your MIDI keyboard';
  if (inp === 'touch') return '👆 Tap the keys on screen';
  if (inputState === 'on') return '🎙️ Listening through the microphone';
  if (inputState === 'denied') return '⚠️ Microphone blocked — allow it in Android settings, or use the on-screen keys';
  if (inputState === 'error') return '⚠️ No microphone found — you can use the on-screen keys';
  return '🎙️ Starting the microphone…';
}

// ---- Standalone screen with results -------------------------------------------------------------------

export function Player({ songId, song: given, hands, mode, tempo, kind = 'song', id, loopBars }) {
  const { profile: p } = useApp();
  const song = given || songById(songId);
  const [result, setResult] = useState(null);
  const [run, setRun] = useState({ key: 0, hands, mode, tempo, loopBars, trainer: false });
  if (!song) { nav.back(); return null; }
  const kids = p?.mode === 'kids';
  const onFinish = (res, ctx) => {
    let rec = { xp: 0, achievements: [], levelUp: 0 };
    if (p && res.mode !== 'listen') {
      rec = recordResult(p, kind === 'exercise' || song.exercise ? 'exercise' : 'song', id || song.id, res);
      refreshProfile();
    }
    if (rec.levelUp) audio.sfx.levelUp();
    setResult({ res, rec, ctx });
  };
  const again = (extra = {}) => {
    setRun({ key: run.key + 1, hands: result.ctx.hands, mode: result.ctx.mode, tempo: result.ctx.tempo, loopBars: null, trainer: false, ...extra });
    setResult(null);
  };
  return html`<div class="screen">
    <${PlayerView} key=${run.key} song=${song} hands=${run.hands} mode=${run.mode} tempo=${run.tempo} loopBars=${run.loopBars} trainer=${run.trainer} onFinish=${onFinish} />
    ${result ? html`<${Results} kids=${kids} ...${result} onRetry=${() => again()}
      onPractice=${(spot) => again({ mode: 'wait', loopBars: [spot.from, spot.to], trainer: true, tempo: Math.min(result.ctx.tempo, 0.7) })}
      onDone=${() => nav.back()} />` : null}
  </div>`;
}

export function Results({ res, rec, kids, onRetry, onDone, onPractice, doneLabel }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let i = 0;
    const t = setInterval(() => { i++; setShown(i); if (i <= res.stars) audio.sfx.star(i - 1); if (i >= 3) clearInterval(t); }, 380);
    return () => clearInterval(t);
  }, []);
  const msg = res.mode === 'listen' ? 'That’s how it goes!'
    : res.stars === 3 ? (kids ? 'WOW! Superstar! 🌟' : 'Outstanding')
    : res.stars === 2 ? (kids ? 'Great job! 🎉' : 'Great playing')
    : res.stars === 1 ? (kids ? 'Nice work! Keep going!' : 'Good — practise it again')
    : (kids ? 'Good try! Let’s try again 💪' : 'Keep at it — slow it down and try again');
  const bars = res.bars || [];
  const spot = res.spot;
  const worst = Math.max(1, ...bars);
  return html`<${Modal}>
    ${res.stars >= 2 ? html`<${Confetti} />` : null}
    <div class="results">
      ${kids ? html`<div style="display:flex;justify-content:center"><${Mascot} size=${100} mood=${res.stars >= 2 ? 'wow' : 'happy'} /></div>` : null}
      <h2 style="margin:6px 0">${msg}</h2>
      ${res.mode !== 'listen' ? html`
        <div class="big-stars">${[1, 2, 3].map((i) => html`<span class=${shown >= i && res.stars >= i ? 'on' : ''}>⭐</span>`)}</div>
        <div class="acc">${Math.round(res.accuracy * 100)}%</div>
        <div class="breakdown">
          ${res.mode === 'play' ? html`
            <div><b style="color:#6ee7f9">${res.counts.perfect}</b><small>Perfect</small></div>
            <div><b style="color:#4ade80">${res.counts.great}</b><small>Great</small></div>
            <div><b style="color:#fbbf24">${res.counts.good}</b><small>Good</small></div>
            <div><b style="color:#9aa3c7">${res.counts.miss}</b><small>Missed</small></div>` : html`
            <div><b style="color:var(--good)">${res.counts.hit}</b><small>Correct</small></div>`}
          <div><b style="color:var(--bad)">${res.counts.wrong}</b><small>Wrong keys</small></div>
          <div><b>${res.maxCombo}</b><small>Best combo</small></div>
          <div><b>${res.score.toLocaleString()}</b><small>Score</small></div>
        </div>
        ${bars.length > 1 && bars.length <= 64 ? html`<div class="bar-map" title="How each bar went">
          ${bars.map((e, i) => html`<i class=${(e === 0 ? 'ok' : e / worst > 0.5 ? 'bad' : 'meh') + (spot && i >= spot.from && i <= spot.to ? ' spot' : '')}></i>`)}
        </div>
        <div class="bar-map-key">${spot ? (kids ? `Bars ${spot.from + 1}–${spot.to + 1} were tricky` : `Bars ${spot.from + 1}–${spot.to + 1} need the most work`) : (kids ? 'Every bar was clean! ✨' : 'Every bar clean')}</div>` : null}` : null}
      ${rec?.xp ? html`<div class="xp-gain">+${rec.xp} XP${rec.levelUp ? ` · Level ${rec.levelUp}! 🎉` : ''}</div>` : null}
      ${rec?.achievements?.length ? html`<div class="badge-row">${rec.achievements.map((a, i) => html`<div class="badge" style=${{ animationDelay: 0.6 + i * 0.15 + 's' }}>${a.icon} ${a.title}</div>`)}</div>` : null}
      <div class="row" style="justify-content:center;flex-wrap:wrap">
        ${onRetry ? html`<button class="btn ghost" onClick=${onRetry}>↻ ${kids ? 'Again!' : 'Try again'}</button>` : null}
        ${spot && onPractice && res.mode !== 'listen' ? html`<button class="btn blue" onClick=${() => onPractice(spot)}>🔁 ${kids ? 'Practise the tricky bit' : `Practise bars ${spot.from + 1}–${spot.to + 1}`}</button>` : null}
        <button class="btn" onClick=${onDone}>${doneLabel || (kids ? 'Yay, done!' : 'Done')}</button>
      </div>
    </div>
  </${Modal}>`;
}
