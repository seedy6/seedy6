// Canvas drawing for the keyboard and the falling notes ("waterfall"), plus touch input on the keys.

import { isBlack, pitchClass, noteName, PITCH_COLORS } from '../music/theory.js';
import { emit } from '../input.js';

// ---- Colours --------------------------------------------------------------------------------------

export function paletteFor(mode) {
  if (mode === 'kids') {
    return {
      kids: true,
      bgTop: '#2a2470', bgBottom: '#1b1650', lane: 'rgba(255,255,255,0.05)', laneC: 'rgba(255,255,255,0.10)',
      beat: 'rgba(255,255,255,0.06)', bar: 'rgba(255,255,255,0.16)',
      R: ['#ffb36b', '#ff6a3d'], L: ['#7f8cff', '#4b5bff'],
      hit: '#5bd97a', wrong: '#ff4d6d', expect: '#ffe156', auto: 'rgba(255,255,255,0.65)',
      text: '#ffffff', hitLine: '#ffe156', pitchColors: true,
    };
  }
  return {
    kids: false,
    bgTop: '#06070f', bgBottom: '#0b0d1d', lane: 'rgba(255,255,255,0.025)', laneC: 'rgba(255,255,255,0.07)',
    beat: 'rgba(255,255,255,0.04)', bar: 'rgba(130,140,255,0.16)',
    R: ['#7ff3ff', '#22c3e6'], L: ['#c4a6ff', '#8b5cf6'],
    hit: '#4ade80', wrong: '#fb7185', expect: '#fbbf24', auto: 'rgba(200,210,255,0.55)',
    text: '#06101a', hitLine: '#6ee7f9', pitchColors: false,
  };
}

// ---- Layout ------------------------------------------------------------------------------------------

/** Key rectangles for a range across a width. Black keys sit between their whites, nudged like a real piano. */
export function layoutKeys(lo, hi, width) {
  const whites = [];
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites.push(m);
  const ww = width / whites.length;
  const keys = new Map();
  whites.forEach((m, i) => keys.set(m, { midi: m, x: i * ww, w: ww, black: false }));
  const bw = ww * 0.6;
  const nudge = { 1: -0.12, 3: 0.12, 6: -0.15, 8: 0, 10: 0.15 };
  for (let m = lo; m <= hi; m++) {
    if (!isBlack(m)) continue;
    const left = keys.get(m - 1);
    const x = left ? left.x + ww : 0;
    keys.set(m, { midi: m, x: x - bw / 2 + nudge[pitchClass(m)] * bw, w: bw, black: true });
  }
  return { keys, whiteW: ww, lo, hi };
}

export function keyAt(layout, x, y, kbTop, kbH) {
  if (y < kbTop || y > kbTop + kbH) return null;
  const blackH = kbH * 0.62;
  if (y - kbTop < blackH) {
    for (const k of layout.keys.values()) if (k.black && x >= k.x && x <= k.x + k.w) return k.midi;
  }
  for (const k of layout.keys.values()) if (!k.black && x >= k.x && x <= k.x + k.w) return k.midi;
  return null;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const hexA = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

// ---- Keyboard --------------------------------------------------------------------------------------------

/**
 * state: {pressed: Map midi→color, expect: Set, labels: 'letters'|'solfege'|'none', glow: Map midi→0..1, fingers: Map midi→n}
 */
export function drawKeyboard(ctx, layout, top, height, pal, state) {
  const { keys } = layout;
  const t = performance.now() / 1000;
  // Felt strip
  ctx.fillStyle = pal.kids ? '#ff6a3d' : '#7f1d3a';
  ctx.fillRect(0, top - 3, layout.whiteW * [...keys.values()].filter((k) => !k.black).length, 3);
  for (const k of keys.values()) {
    if (k.black) continue;
    const pressed = state.pressed?.get(k.midi);
    const expect = state.expect?.has(k.midi);
    const x = k.x + 0.5, w = k.w - 1;
    let g = ctx.createLinearGradient(0, top, 0, top + height);
    if (pressed) { g.addColorStop(0, pressed); g.addColorStop(1, hexA(pressed.startsWith('#') ? pressed : '#ffffff', 0.85)); }
    else if (pal.kids && state.colorKeys) { const c = PITCH_COLORS[pitchClass(k.midi)]; g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#ffffff'); g.addColorStop(1, hexA(c, 0.55)); }
    else { g.addColorStop(0, '#f4f5fb'); g.addColorStop(0.85, '#ffffff'); g.addColorStop(1, '#dfe2ee'); }
    ctx.fillStyle = g;
    roundRect(ctx, x, top, w, height, Math.min(6, w * 0.2));
    ctx.fill();
    if (expect && !pressed) {
      const a = 0.45 + 0.35 * Math.sin(t * 6);
      ctx.fillStyle = hexA(pal.expect, a);
      roundRect(ctx, x + 2, top + height * 0.45, w - 4, height * 0.55 - 3, 5);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x + w, top, 1, height);
    labelKey(ctx, k, top, height, pal, state, false);
  }
  for (const k of keys.values()) {
    if (!k.black) continue;
    const pressed = state.pressed?.get(k.midi);
    const expect = state.expect?.has(k.midi);
    const h = height * 0.62;
    const g = ctx.createLinearGradient(0, top, 0, top + h);
    if (pressed) { g.addColorStop(0, pressed); g.addColorStop(1, '#222'); }
    else { g.addColorStop(0, '#2a2c38'); g.addColorStop(0.8, '#0f1017'); g.addColorStop(1, '#3a3d4c'); }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, k.x + 2, top, k.w, h + 3, 4);
    ctx.fill();
    ctx.fillStyle = g;
    roundRect(ctx, k.x, top - 1, k.w, h, 4);
    ctx.fill();
    if (!pressed) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      roundRect(ctx, k.x + k.w * 0.18, top + 2, k.w * 0.64, h * 0.75, 3);
      ctx.fill();
    }
    if (expect && !pressed) {
      const a = 0.55 + 0.35 * Math.sin(t * 6);
      ctx.fillStyle = hexA(pal.expect, a);
      roundRect(ctx, k.x + 2, top + h * 0.5, k.w - 4, h * 0.45, 3);
      ctx.fill();
    }
    labelKey(ctx, k, top, h, pal, state, true);
  }
}

function labelKey(ctx, k, top, h, pal, state, black) {
  const mode = state.labels || 'letters';
  const finger = state.fingers?.get(k.midi);
  const size = Math.max(9, Math.min(16, k.w * (black ? 0.5 : 0.42)));
  if (finger) {
    const r = Math.min(k.w * 0.38, 13);
    const cy = top + h - r - (black ? 6 : 34);
    ctx.fillStyle = pal.expect;
    ctx.beginPath(); ctx.arc(k.x + k.w / 2, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1a1300';
    ctx.font = `800 ${Math.round(r * 1.25)}px ${pal.kids ? 'Fredoka' : 'Outfit'}, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(finger), k.x + k.w / 2, cy + 1);
  }
  if (mode === 'none' || black) return;
  const isC = pitchClass(k.midi) === 0;
  if (mode === 'c-only' && !isC) return;
  ctx.font = `${isC ? 700 : 500} ${size}px ${pal.kids ? 'Fredoka' : 'Outfit'}, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.kids && state.colorKeys ? PITCH_COLORS[pitchClass(k.midi)] : (isC ? '#5b6cff' : '#9aa0b8');
  const label = noteName(k.midi, { octave: isC && mode !== 'solfege', style: mode === 'solfege' ? 'solfege' : 'letter' });
  ctx.fillText(label, k.x + k.w / 2, top + h - 10);
}

// ---- Particles ------------------------------------------------------------------------------------------------

export class Particles {
  constructor() { this.list = []; }
  burst(x, y, color, n = 16, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9;
      const v = (80 + Math.random() * 260) * power;
      this.list.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, size: 2 + Math.random() * 3.5, color });
    }
    if (this.list.length > 600) this.list.splice(0, this.list.length - 600);
  }
  draw(ctx, dt) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.list) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; p.vx *= 0.985;
      p.life -= dt * 1.6;
      if (p.life <= 0) continue;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    this.list = this.list.filter((p) => p.life > 0);
  }
}

// ---- Sheet-music strip ---------------------------------------------------------------------------------
// A simple scrolling staff above the falling notes: note heads, stems, flags, dots, accidentals, ledger
// and bar lines, spaced by time. (No beams or rests — it is a reading aid, not an engraving.)

const LETTER = { 0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6 };
function staffStep(midi, flats) {
  const pc = pitchClass(midi), oct = Math.floor(midi / 12) - 1;
  if (LETTER[pc] != null) return { step: oct * 7 + LETTER[pc], acc: 0 };
  return flats ? { step: oct * 7 + LETTER[pc + 1], acc: -1 } : { step: oct * 7 + LETTER[pc - 1], acc: 1 };
}
const E4_STEP = 4 * 7 + 2, G2_STEP = 2 * 7 + 4;
const NICE = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.25];
const TREBLE = typeof Path2D !== 'undefined' ? new Path2D('M26 118 Q14 120 14 108 Q14 98 26 98 Q36 98 36 110 L30 6 Q30 -6 40 2 Q48 14 30 36 Q4 62 8 84 Q12 100 30 100 Q50 100 50 84 Q50 70 34 70 Q22 70 22 82') : null;
const BASS = typeof Path2D !== 'undefined' ? new Path2D('M6 14 Q8 0 22 0 Q42 0 42 22 Q42 50 8 70') : null;

export function drawStaffStrip(ctx, f, w, H, pal, flats) {
  const chart = f.chart;
  const two = chart.hands.length > 1;
  const g = two ? Math.min(9.5, H / 18.5) : Math.min(11, H / 10.5); // gap between staff lines
  const font = pal.kids ? 'Fredoka' : 'Outfit';
  const staves = [];
  if (two) {
    staves.push({ hand: 'R', top: H * 0.5 - g * 6.2, bottomStep: E4_STEP, clef: 'treble' });
    staves.push({ hand: 'L', top: H * 0.5 + g * 1.9, bottomStep: G2_STEP, clef: 'bass' });
  } else {
    const hand = chart.hands[0];
    const lowish = chart.notes.length && chart.notes.reduce((a, n) => a + n.midi, 0) / chart.notes.length < 57;
    staves.push({ hand, top: H * 0.5 - g * 2, bottomStep: lowish ? G2_STEP : E4_STEP, clef: lowish ? 'bass' : 'treble' });
  }
  const playX = Math.max(120, w * 0.2);
  const pps = (pal.kids ? 92 : 80) / chart.beat;
  const time = f.time;
  const line = pal.kids ? 'rgba(255,255,255,0.5)' : 'rgba(200,210,255,0.38)';

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, w, H); ctx.clip();
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, pal.kids ? '#332c86' : '#0d1024'); bg.addColorStop(1, pal.kids ? '#2a2470' : '#080a18');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, H);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, H - 1, w, 1);

  // Staff lines
  ctx.fillStyle = line;
  for (const st of staves) for (let i = 0; i < 5; i++) ctx.fillRect(0, Math.round(st.top + i * g), w, 1);
  // Bar lines
  const barLen = chart.beat * chart.beatsPerBar;
  const yTop = staves[0].top, yBot = staves[staves.length - 1].top + 4 * g;
  for (let b = Math.max(0, Math.floor((time - playX / pps) / barLen)); ; b++) {
    const x = playX + (b * barLen - time) * pps - g * 1.4;
    if (x > w) break;
    if (x > 0) ctx.fillRect(Math.round(x), yTop, 1, yBot - yTop);
  }
  // Loop region
  if (f.loop) {
    ctx.fillStyle = 'rgba(251,191,36,0.10)';
    const x0 = playX + (f.loop[0] - time) * pps - g * 1.4, x1 = playX + (f.loop[1] - time) * pps - g * 1.4;
    ctx.fillRect(Math.max(0, x0), 0, Math.min(w, x1) - Math.max(0, x0), H);
  }

  // Notes
  ctx.lineCap = 'round';
  for (const n of chart.notes) {
    const x = playX + (n.t - time) * pps;
    if (x < -30) continue;
    if (x > w + 30) break;
    const st = staves.find((s) => s.hand === n.hand) || staves[0];
    const { step, acc } = staffStep(n.midi, flats);
    const bottomY = st.top + 4 * g;
    const y = bottomY - (step - st.bottomStep) * (g / 2);
    const state = f.noteState && f.noteState.get(n.id);
    const user = f.hands.includes(n.hand) && f.mode !== 'listen';
    const judged = state && state.judged;
    const now = n.t <= time + 0.02 && n.t + n.d > time;
    let color = user ? '#f2f4ff' : 'rgba(210,216,255,0.42)';
    if (judged === 'miss') color = '#7a819e';
    else if (judged && judged !== 'skipped') color = pal.hit;
    else if (now && user) color = pal.expect;
    ctx.fillStyle = color; ctx.strokeStyle = color;
    // Ledger lines
    ctx.lineWidth = 1.2;
    for (let sp = st.bottomStep - 2; sp >= step; sp -= 2) { const ly = bottomY - (sp - st.bottomStep) * (g / 2); ctx.beginPath(); ctx.moveTo(x - g * 1.1, ly); ctx.lineTo(x + g * 1.1, ly); ctx.stroke(); }
    for (let sp = st.bottomStep + 10; sp <= step; sp += 2) { const ly = bottomY - (sp - st.bottomStep) * (g / 2); ctx.beginPath(); ctx.moveTo(x - g * 1.1, ly); ctx.lineTo(x + g * 1.1, ly); ctx.stroke(); }
    // Length → note shape
    const beats = n.d / chart.beat;
    let kind = NICE[0];
    for (const v of NICE) if (Math.abs(Math.log(beats / v)) < Math.abs(Math.log(beats / kind))) kind = v;
    const hollow = kind >= 2;
    const dotted = kind === 3 || kind === 1.5 || kind === 0.75;
    if (now && user && !judged) { ctx.shadowColor = pal.expect; ctx.shadowBlur = 14; }
    ctx.save();
    ctx.translate(x, y); ctx.rotate(-0.35);
    ctx.beginPath(); ctx.ellipse(0, 0, g * 0.66, g * 0.47, 0, 0, Math.PI * 2);
    if (hollow) { ctx.lineWidth = g * 0.22; ctx.stroke(); } else ctx.fill();
    ctx.restore();
    ctx.shadowBlur = 0;
    if (dotted) { ctx.beginPath(); ctx.arc(x + g * 1.15, y - (step % 2 === st.bottomStep % 2 ? g * 0.25 : 0), g * 0.16, 0, Math.PI * 2); ctx.fill(); }
    if (kind < 4) {
      const up = step < st.bottomStep + 4;
      const sx = up ? x + g * 0.6 : x - g * 0.6;
      const ey = up ? y - g * 3.2 : y + g * 3.2;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(sx, ey); ctx.stroke();
      const flags = kind <= 0.25 ? 2 : kind <= 0.75 ? 1 : 0;
      for (let i = 0; i < flags; i++) {
        const fy = ey + (up ? 1 : -1) * i * g * 0.75;
        ctx.beginPath(); ctx.moveTo(sx, fy);
        ctx.quadraticCurveTo(sx + g * 1.0, fy + (up ? 1 : -1) * g * 0.6, sx + g * 0.55, fy + (up ? 1 : -1) * g * 1.5);
        ctx.stroke();
      }
    }
    if (acc) {
      ctx.font = `600 ${Math.round(g * 1.9)}px ${font}, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(acc > 0 ? '♯' : '♭', x - g * 1.5, y + (acc > 0 ? 0 : -g * 0.2));
    }
  }

  // Clefs on a fade, so notes slide out underneath
  const fade = ctx.createLinearGradient(0, 0, playX - g * 2.4, 0);
  fade.addColorStop(0, pal.kids ? '#2e2779' : '#0a0c1c'); fade.addColorStop(0.62, pal.kids ? '#2e2779' : '#0a0c1c'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, playX - g * 2.4, H - 1);
  ctx.fillStyle = line;
  for (const st of staves) for (let i = 0; i < 5; i++) ctx.fillRect(0, Math.round(st.top + i * g), playX - g * 2.4, 1);
  ctx.strokeStyle = '#eef1ff'; ctx.fillStyle = '#eef1ff';
  for (const st of staves) {
    const sc = g / 18;
    ctx.save();
    if (st.clef === 'treble') { ctx.translate(16, st.top - 26 * sc); ctx.scale(sc, sc); ctx.lineWidth = 4.5; ctx.stroke(TREBLE); }
    else {
      ctx.translate(16, st.top - 2 * sc); ctx.scale(sc, sc); ctx.lineWidth = 4.5; ctx.stroke(BASS);
      for (const [cx, cy, r] of [[10, 14, 6], [52, 10, 3.5], [52, 28, 3.5]]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
  }
  // Play line
  const pl = ctx.createLinearGradient(0, 0, 0, H);
  pl.addColorStop(0, 'rgba(0,0,0,0)'); pl.addColorStop(0.5, pal.hitLine); pl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = pl;
  ctx.globalAlpha = f.waiting ? 1 : 0.7;
  ctx.fillRect(playX - g * 1.4, 4, 2, H - 8);
  ctx.restore();
}

// ---- Waterfall --------------------------------------------------------------------------------------------------

/**
 * Draws one frame: background lanes and beat lines, falling notes, the hit line, judgement pop-ups and
 * the keyboard. Stateless apart from particles and pop-ups, so the screen just calls draw() each frame.
 */
export class Waterfall {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.pal = paletteFor(opts.mode);
    this.range = opts.range;
    this.labels = opts.labels || 'letters';
    this.showFingers = opts.showFingers ?? true;
    this.colorKeys = opts.colorKeys ?? this.pal.kids;
    this.secondsVisible = opts.secondsVisible || 3.2;
    this.particles = new Particles();
    this.popups = [];
    this.keyFlash = new Map(); // midi → {color, until}
    this.lastFrame = performance.now();
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.kbH = Math.round(Math.min(220, Math.max(110, this.h * 0.27)));
    this.kbTop = this.h - this.kbH;
    this.layout = layoutKeys(this.range[0], this.range[1], this.w);
  }

  setRange(range) { this.range = range; this.layout = layoutKeys(range[0], range[1], this.w); }

  /** Height of the sheet-music strip: one staff for one hand, a grand staff for two. */
  staffHeight(chart) {
    const rows = chart && chart.hands.length > 1 ? 2 : 1;
    const want = rows === 2 ? 176 : 118;
    return Math.round(Math.min(want, (this.h - this.kbH) * 0.42));
  }

  /** Sharps or flats? Decided once per chart from the black keys it uses. */
  spelling(chart) {
    if (!chart) return false;
    if (this.spellKey !== chart.key) {
      const pcs = new Set(chart.notes.map((n) => pitchClass(n.midi)));
      this.spellKey = chart.key;
      this.flats = (pcs.has(10) || pcs.has(3)) && !pcs.has(6) && !pcs.has(1) && !pcs.has(8);
    }
    return this.flats;
  }

  noteColor(n) {
    if (this.pal.pitchColors) { const c = PITCH_COLORS[pitchClass(n.midi)]; return [c, c]; }
    return this.pal[n.hand === 'L' ? 'L' : 'R'];
  }

  flash(midi, color, ms = 220) { this.keyFlash.set(midi, { color, until: performance.now() + ms }); }

  judge(j) {
    const k = this.layout.keys.get(j.midi);
    if (!k) return;
    const x = k.x + k.w / 2;
    const colors = { perfect: '#6ee7f9', great: '#4ade80', good: '#fbbf24', hit: this.pal.hit, miss: '#9aa3c7', wrong: this.pal.wrong };
    const labels = { perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss', wrong: '' , hit: '' };
    const c = colors[j.grade];
    if (j.grade !== 'miss' && j.grade !== 'wrong') {
      const base = j.note ? this.noteColor(j.note)[0] : c;
      this.particles.burst(x, this.kbTop - 2, base, j.grade === 'perfect' ? 22 : 14, j.grade === 'perfect' ? 1.2 : 0.9);
      this.particles.burst(x, this.kbTop - 2, '#ffffff', 5, 0.6);
    }
    if (j.grade === 'wrong') this.flash(j.midi, this.pal.wrong, 350);
    if (labels[j.grade]) this.popups.push({ x, y: this.kbTop - 28, text: labels[j.grade], color: c, born: performance.now() });
    if (j.combo && j.combo % 10 === 0 && j.combo >= 10) this.popups.push({ x: this.w / 2, y: this.kbTop * 0.45, text: `${j.combo} combo!`, color: '#fbbf24', born: performance.now(), big: true });
    if (this.popups.length > 20) this.popups.shift();
  }

  /**
   * @param f.chart, f.time (chart seconds), f.noteState (id→{judged}), f.hands (user hands)
   * @param f.pressed Map midi→source, f.auto Map midi→true (other hand sounding), f.expect Set
   * @param f.loop [a,b] | null, f.tempo
   */
  draw(f) {
    const { ctx, w, h, kbTop, layout, pal } = this;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const top0 = f.staff ? this.staffHeight(f.chart) : 0; // room for the sheet-music strip
    const pps = (kbTop - top0) / this.secondsVisible; // pixels per chart second
    const time = f.time;
    const yOf = (t) => kbTop - (t - time) * pps;

    ctx.save();
    ctx.beginPath(); ctx.rect(0, top0, w, kbTop - top0); ctx.clip();
    // Background
    const bg = ctx.createLinearGradient(0, 0, 0, kbTop);
    bg.addColorStop(0, pal.bgTop); bg.addColorStop(1, pal.bgBottom);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, kbTop);
    // Lanes: a faint line at every C and F
    for (const k of layout.keys.values()) {
      if (k.black) continue;
      const pc = pitchClass(k.midi);
      if (pc === 0 || pc === 5) { ctx.fillStyle = pc === 0 ? pal.laneC : pal.lane; ctx.fillRect(Math.round(k.x), 0, 1, kbTop); }
    }
    for (const k of layout.keys.values()) if (k.black) { ctx.fillStyle = 'rgba(255,255,255,0.018)'; ctx.fillRect(k.x, 0, k.w, kbTop); }
    // Beat and bar lines
    if (f.chart) {
      const beat = f.chart.beat;
      const bpb = f.chart.beatsPerBar || 4;
      const first = Math.floor((time - 0.5) / beat);
      const last = Math.ceil((time + this.secondsVisible + 0.5) / beat);
      for (let b = Math.max(0, first); b <= last; b++) {
        const y = yOf(b * beat);
        if (y < 0 || y > kbTop) continue;
        const isBar = Math.abs((b / bpb) - Math.round(b / bpb)) < 1e-6;
        ctx.fillStyle = isBar ? pal.bar : pal.beat;
        ctx.fillRect(0, Math.round(y), w, isBar ? 2 : 1);
      }
      if (f.loop) {
        ctx.fillStyle = 'rgba(251,191,36,0.10)';
        const y1 = yOf(f.loop[1]), y0 = yOf(f.loop[0]);
        ctx.fillRect(0, Math.max(0, y1), w, Math.min(kbTop, y0) - Math.max(0, y1));
        ctx.fillStyle = 'rgba(251,191,36,0.7)';
        if (y1 > 0 && y1 < kbTop) ctx.fillRect(0, y1, w, 2);
        if (y0 > 0 && y0 < kbTop) ctx.fillRect(0, y0, w, 2);
      }
    }

    // Notes
    const fingers = new Map();
    if (f.chart) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const font = pal.kids ? 'Fredoka' : 'Outfit';
      for (const n of f.chart.notes) {
        const yBottom = yOf(n.t);
        const yTop = yOf(n.t + n.d);
        if (yTop >= kbTop) continue; // already gone past
        if (yBottom < -4) break;
        const k = layout.keys.get(n.midi);
        if (!k) continue;
        const st = f.noteState?.get(n.id);
        const user = f.hands.includes(n.hand) && f.mode !== 'listen';
        const [c1, c2] = this.noteColor(n);
        const pad = k.black ? 1 : Math.max(1.5, k.w * 0.08);
        const x = k.x + pad, nw = k.w - pad * 2;
        const top = Math.max(-10, yTop), bottom = Math.min(kbTop, yBottom - 1);
        if (bottom <= top) continue;
        const judged = st && st.judged;
        const playing = n.t <= time && n.t + n.d > time;
        ctx.globalAlpha = user ? (judged === 'miss' ? 0.35 : 1) : 0.42;
        const g = ctx.createLinearGradient(x, 0, x + nw, 0);
        g.addColorStop(0, c1); g.addColorStop(1, c2);
        if (playing && user) { ctx.shadowColor = c1; ctx.shadowBlur = 18; }
        ctx.fillStyle = judged === 'miss' ? '#59607d' : g;
        roundRect(ctx, x, top, nw, bottom - top, Math.min(8, nw * 0.35));
        ctx.fill();
        ctx.shadowBlur = 0;
        // Gloss
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        roundRect(ctx, x + 2, top + 2, Math.max(1, nw * 0.35), Math.max(1, bottom - top - 4), Math.min(6, nw * 0.2));
        ctx.fill();
        if (judged && judged !== 'miss' && judged !== 'skipped') {
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          roundRect(ctx, x, top, nw, bottom - top, Math.min(8, nw * 0.35));
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        // Letter inside the note
        if (user && this.labels !== 'none' && nw > 16 && bottom - top > 20) {
          ctx.fillStyle = pal.kids ? '#ffffff' : 'rgba(6,16,26,0.85)';
          ctx.font = `700 ${Math.round(Math.min(18, nw * 0.5))}px ${font}, sans-serif`;
          const label = noteName(n.midi, { octave: false, style: this.labels === 'solfege' ? 'solfege' : 'letter' });
          ctx.fillText(label, x + nw / 2, Math.max(top + 12, bottom - 14));
        }
        if (user && this.showFingers && n.finger && !judged && n.t - time < this.secondsVisible * 0.6 && n.t >= time - 0.05) {
          if (!fingers.has(n.midi)) fingers.set(n.midi, n.finger);
        }
      }
    }

    ctx.restore();
    if (top0) drawStaffStrip(ctx, f, w, top0, pal, this.spelling(f.chart));

    // Hit line
    const hl = ctx.createLinearGradient(0, kbTop - 14, 0, kbTop);
    hl.addColorStop(0, 'rgba(0,0,0,0)');
    hl.addColorStop(1, hexA(pal.hitLine, f.waiting ? 0.55 : 0.28));
    ctx.fillStyle = hl;
    ctx.fillRect(0, kbTop - 14, w, 14);

    // Keyboard
    const pressed = new Map();
    for (const [m, color] of f.auto || []) pressed.set(m, color === true ? pal.auto : color);
    for (const [m] of f.pressed || []) pressed.set(m, f.expectHit?.has(m) ? pal.hit : (f.colorForPress ? f.colorForPress(m) : pal.R[0]));
    for (const [m, fl] of this.keyFlash) {
      if (fl.until < now) this.keyFlash.delete(m);
      else pressed.set(m, fl.color);
    }
    drawKeyboard(ctx, layout, kbTop, this.kbH, pal, { pressed, expect: f.expect, labels: this.labels, fingers: this.showFingers ? fingers : null, colorKeys: this.colorKeys });
    // Glow above pressed keys
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [m, color] of pressed) {
      const k = layout.keys.get(m);
      if (!k) continue;
      const g = ctx.createRadialGradient(k.x + k.w / 2, kbTop, 0, k.x + k.w / 2, kbTop, k.w * 2.2);
      g.addColorStop(0, hexA(color.startsWith('#') ? color : '#ffffff', 0.55));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(k.x - k.w * 2, kbTop - k.w * 2.2, k.w * 5, k.w * 2.2);
    }
    ctx.restore();

    this.particles.draw(ctx, dt);
    // Pop-ups
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.popups = this.popups.filter((p) => now - p.born < 800);
    for (const p of this.popups) {
      const a = (now - p.born) / 800;
      ctx.globalAlpha = 1 - a;
      ctx.font = `800 ${p.big ? 44 : 20}px ${pal.kids ? 'Fredoka' : 'Outfit'}, sans-serif`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(5,6,14,0.85)';
      ctx.strokeText(p.text, p.x, p.y - a * 40);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y - a * 40);
    }
    ctx.globalAlpha = 1;
  }
}

// ---- Touch on the on-screen keys ------------------------------------------------------------------------------

/** Lets fingers play the drawn keyboard (with glissando). getGeom() → {layout, top, height}. */
export function attachTouch(canvas, getGeom, { source = 'touch', enabled = () => true } = {}) {
  const active = new Map(); // pointerId → midi
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => {
    if (!enabled()) return;
    const g = getGeom();
    const [x, y] = pos(e);
    const m = keyAt(g.layout, x, y, g.top, g.height);
    if (m == null) return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    active.set(e.pointerId, m);
    const vel = Math.min(1, 0.45 + ((y - g.top) / g.height) * 0.55);
    emit('on', m, vel, source);
  };
  const move = (e) => {
    if (!active.has(e.pointerId)) return;
    const g = getGeom();
    const [x, y] = pos(e);
    const m = keyAt(g.layout, x, y, g.top, g.height);
    const cur = active.get(e.pointerId);
    if (m === cur) return;
    emit('off', cur, 0, source);
    if (m == null) { active.delete(e.pointerId); return; }
    active.set(e.pointerId, m);
    emit('on', m, 0.7, source);
  };
  const up = (e) => {
    const m = active.get(e.pointerId);
    if (m == null) return;
    active.delete(e.pointerId);
    emit('off', m, 0, source);
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', up);
  return () => {
    for (const m of active.values()) emit('off', m, 0, source);
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('pointerleave', up);
  };
}
