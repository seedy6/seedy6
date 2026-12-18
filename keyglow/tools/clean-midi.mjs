#!/usr/bin/env node
// Clean a piano MIDI file so that Keyglow can teach it.
//
//   node tools/clean-midi.mjs in.mid out.mid [options]
//
// Many MIDI files from the internet are machine transcriptions of a recording:
// one track, notes a little off the beat, notes outside a 61-key keyboard, and
// chords that no hand can play. This tool puts the notes on the beat grid,
// moves them into the keyboard range, gives each note to a hand, thins chords
// that are too large, and writes a MIDI file with one track for each hand.
// Keyglow's Import screen keeps the hands from two tracks.
//
// Options
//   --title "Name"     the song name (Keyglow shows it as the title)
//   --bpm N            read the file at this tempo (default: the file's tempo)
//   --grid 4[,6]       steps in one beat; "4,6" keeps sixteenths and triplets (default 4)
//   --lead BEATS       add this rest before the first note (for a pickup)
//   --cut BAR:BEAT:N   remove N beats at this place of the input file (1-based);
//                      use it for an extra beat that moves the later bar lines
//   --range C2-C7      the keys of the keyboard (default C2-C7, 61 keys)
//   --max-span N       the widest chord for one hand, in semitones (default 12)
//   --max-notes N      the most notes for one hand at one time (default 4)
//   --roll SECONDS     keys that start this soon after the key before are one rolled chord (default 0.07; 0 = off)
//   --beats-per-bar N  default 4
//   --report-only      print the report and write no file
//
// The report shows, for each group of 8 bars, where the bass notes fall in the
// bar. A good file has most bass notes on beat 1 (or just before it).

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const TPB = 480; // ticks in one beat of the output; 4 and 6 divide it
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (m) => NAMES[m % 12] + (Math.floor(m / 12) - 1);
export function noteNumber(name) {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`"${name}" is not a note name`);
  return 'C D EF G A B'.indexOf(m[1].toUpperCase()) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
}

// ---- Read and write MIDI -----------------------------------------------------------------------------

/** → { bpm, beatsPerBar, name, notes: [{midi, t, d, vel, track}] } with t and d in seconds. */
export function parseMidi(buf) {
  if (buf.toString('latin1', 0, 4) !== 'MThd') throw new Error('This is not a MIDI file.');
  let i = 8 + buf.readUInt32BE(4);
  const ntr = buf.readUInt16BE(10), div = buf.readUInt16BE(12);
  if (div & 0x8000) throw new Error('MIDI files with SMPTE time are not supported.');
  const vlq = () => { let v = 0, b; do { b = buf[i++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
  const tempos = [], notes = [];
  let beatsPerBar = null, name = '';
  for (let t = 0; t < ntr; t++) {
    const end = i + 8 + buf.readUInt32BE(i + 4);
    i += 8;
    let tick = 0, status = 0;
    const open = new Map();
    while (i < end) {
      tick += vlq();
      const b = buf[i];
      if (b === 0xff) {
        const type = buf[i + 1];
        i += 2;
        const len = vlq();
        if (type === 0x51) tempos.push({ tick, us: buf.readUIntBE(i, 3) });
        else if (type === 0x58 && beatsPerBar == null) beatsPerBar = buf[i] * (4 / 2 ** buf[i + 1]);
        else if (type === 0x03 && !name) name = buf.toString('utf8', i, i + len);
        i += len;
      } else if (b === 0xf0 || b === 0xf7) {
        i++;
        i += vlq();
      } else {
        if (b & 0x80) { status = b; i++; }
        const kind = status & 0xf0, ch = status & 0x0f;
        if (kind === 0xc0 || kind === 0xd0) { i++; continue; }
        const a = buf[i], v = buf[i + 1];
        i += 2;
        if (ch === 9) continue; // drums
        const key = ch * 128 + a;
        if (kind === 0x90 && v > 0) {
          if (!open.has(key)) open.set(key, []);
          open.get(key).push({ tick, v });
        } else if (kind === 0x80 || kind === 0x90) {
          const on = open.get(key)?.shift();
          if (on) notes.push({ midi: a, tick: on.tick, endTick: tick, vel: on.v / 127, track: t });
        }
      }
    }
    i = end;
  }
  tempos.sort((a, b) => a.tick - b.tick);
  if (!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, us: 500000 });
  let sec = 0;
  tempos.forEach((tp, k) => { tp.sec = sec; if (tempos[k + 1]) sec += ((tempos[k + 1].tick - tp.tick) / div) * (tp.us / 1e6); });
  const toSec = (tick) => {
    let k = tempos.length - 1;
    while (k > 0 && tempos[k].tick > tick) k--;
    return tempos[k].sec + ((tick - tempos[k].tick) / div) * (tempos[k].us / 1e6);
  };
  for (const n of notes) { n.t = toSec(n.tick); n.d = toSec(n.endTick) - n.t; delete n.tick; delete n.endTick; }
  notes.sort((a, b) => a.t - b.t || a.midi - b.midi);
  return { bpm: 60e6 / tempos[0].us, tempoChanges: tempos.length - 1, beatsPerBar: beatsPerBar || 4, name, notes };
}

/** hands: { R: [{midi, start, end, vel}], L: [...] } with start and end in ticks of TPB. */
export function writeMidi({ title = 'Song', bpm, beatsPerBar = 4, hands }) {
  const vlq = (v) => { const out = [v & 0x7f]; while ((v >>= 7)) out.unshift((v & 0x7f) | 0x80); return out; };
  const meta = (type, bytes) => [0xff, type, ...vlq(bytes.length), ...bytes];
  const text = (s) => [...Buffer.from(s, 'utf8')];
  const chunk = (id, bytes) => { const head = Buffer.alloc(8); head.write(id, 'latin1'); head.writeUInt32BE(bytes.length, 4); return Buffer.concat([head, Buffer.from(bytes)]); };
  const us = Math.round(60e6 / bpm);
  const conductor = [
    0, ...meta(0x03, text(title)),
    0, ...meta(0x51, [(us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff]),
    0, ...meta(0x58, [beatsPerBar, 2, 24, 8]),
    0, ...meta(0x2f, []),
  ];
  const track = (name, ch, notes) => {
    const ev = [];
    for (const n of notes) {
      ev.push({ tick: n.start, on: 1, midi: n.midi, vel: Math.max(1, Math.min(127, Math.round((n.vel ?? 0.7) * 127))) });
      ev.push({ tick: n.end, on: 0, midi: n.midi, vel: 0 });
    }
    ev.sort((a, b) => a.tick - b.tick || a.on - b.on || a.midi - b.midi); // a note ends before the same key starts again
    const bytes = [0, ...meta(0x03, text(name)), 0, 0xc0 | ch, 0];
    let at = 0;
    for (const e of ev) { bytes.push(...vlq(e.tick - at), (e.on ? 0x90 : 0x80) | ch, e.midi, e.vel); at = e.tick; }
    bytes.push(0, ...meta(0x2f, []));
    return bytes;
  };
  const tracks = [conductor];
  if (hands.R?.length) tracks.push(track('Right hand', 0, hands.R));
  if (hands.L?.length) tracks.push(track('Left hand', 1, hands.L));
  const head = Buffer.alloc(6);
  head.writeUInt16BE(1, 0); head.writeUInt16BE(tracks.length, 2); head.writeUInt16BE(TPB, 4);
  return Buffer.concat([chunk('MThd', head), ...tracks.map((t) => chunk('MTrk', t))]);
}

// ---- The beat grid -----------------------------------------------------------------------------------

/** How far the notes sit from a grid of `step` seconds that starts at 0: a value in (-step/2, step/2]. */
export function gridOffset(notes, step) {
  let re = 0, im = 0;
  for (const n of notes) { const a = (2 * Math.PI * n.t) / step; re += Math.cos(a); im += Math.sin(a); }
  return (Math.atan2(im, re) / (2 * Math.PI)) * step;
}

/** Snaps a time in beats to the nearest grid place; returns ticks. divs [4, 6] = sixteenths and triplets. */
export function snapBeats(x, divs) {
  const beat = Math.floor(x), frac = x - beat;
  let best = 0, err = Infinity;
  for (const d of divs) {
    const k = Math.round(frac * d), e = Math.abs(frac - k / d);
    if (e < err - 1e-9) { err = e; best = Math.round((k * TPB) / d); }
  }
  return beat * TPB + best;
}

// ---- Hands -------------------------------------------------------------------------------------------

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

/**
 * Gives each note of each strike to a hand. The low notes of a strike go to the left hand and the high
 * notes to the right; the place of the split is the one that costs least: no hand stretches too far,
 * each hand stays near where it was, and a hand that holds a note does not jump away from it.
 */
export function splitHands(notes, { maxSpan = 12 } = {}) {
  const strikes = new Map();
  for (const n of notes) (strikes.get(n.start) || strikes.set(n.start, []).get(n.start)).push(n);
  let pos = { R: 67, L: 48 }, last = { R: -1e9, L: -1e9 };
  const held = { R: [], L: [] };
  for (const start of [...strikes.keys()].sort((a, b) => a - b)) {
    const ps = strikes.get(start).sort((a, b) => a.midi - b.midi);
    for (const h of ['R', 'L']) held[h] = held[h].filter((n) => n.end > start + TPB / 8);
    let best = null;
    for (let i = 0; i <= ps.length; i++) {
      const part = { L: ps.slice(0, i), R: ps.slice(i) };
      let cost = 0;
      for (const h of ['L', 'R']) {
        const mine = part[h].map((n) => n.midi);
        if (!mine.length) continue;
        const span = mine[mine.length - 1] - mine[0];
        if (span > maxSpan) cost += 6 * (span - maxSpan);
        if (mine.length > 5) cost += 8 * (mine.length - 5);
        const all = [...mine, ...held[h].map((n) => n.midi)];
        const reach = Math.max(...all) - Math.min(...all);
        if (reach > maxSpan + 2) cost += 3 * (reach - maxSpan - 2);
        const rest = Math.max(0, (start - last[h]) / TPB); // beats since this hand last played
        cost += (Math.abs(mean(mine) - pos[h]) * 0.5) / (1 + rest);
        for (const m of mine) cost += h === 'L' ? Math.max(0, m - 60) * 0.15 : Math.max(0, 60 - m) * 0.15;
      }
      if (part.L.length && part.L[part.L.length - 1].midi > pos.R + 2) cost += 0.6 * (part.L[part.L.length - 1].midi - pos.R - 2);
      if (part.R.length && part.R[0].midi < pos.L - 2) cost += 0.6 * (pos.L - 2 - part.R[0].midi);
      if (!best || cost < best.cost - 1e-9) best = { cost, part };
    }
    for (const h of ['L', 'R']) {
      if (!best.part[h].length) continue;
      for (const n of best.part[h]) { n.hand = h; held[h].push(n); }
      pos[h] = pos[h] * 0.5 + mean(best.part[h].map((n) => n.midi)) * 0.5;
      last[h] = start;
    }
    if (pos.R - pos.L < 7) { const m = (pos.R + pos.L) / 2; pos = { R: m + 3.5, L: m - 3.5 }; }
  }
  return notes;
}

/** Makes each hand's strike playable: not wider than maxSpan, not more than maxNotes. Returns the notes kept. */
export function thinChords(notes, { maxSpan = 12, maxNotes = 4 } = {}) {
  const groups = new Map();
  for (const n of notes) { const k = `${n.hand}:${n.start}`; (groups.get(k) || groups.set(k, []).get(k)).push(n); }
  const keep = [];
  for (const g of groups.values()) {
    g.sort((a, b) => a.midi - b.midi);
    const right = g[0].hand === 'R';
    // Too wide: the right hand keeps the top (the tune), the left hand keeps the bottom (the bass).
    while (g.length > 1 && g[g.length - 1].midi - g[0].midi > maxSpan) right ? g.shift() : g.pop();
    while (g.length > Math.max(2, maxNotes)) {
      // Remove an inner note: first one that doubles another note an octave away, else the most crowded one.
      let drop = -1;
      for (let i = 1; i < g.length - 1 && drop < 0; i++) if (g.some((o, j) => j !== i && o.midi % 12 === g[i].midi % 12)) drop = i;
      if (drop < 0) {
        let tight = Infinity;
        for (let i = 1; i < g.length - 1; i++) { const room = g[i + 1].midi - g[i - 1].midi; if (room < tight) { tight = room; drop = i; } }
      }
      g.splice(drop, 1);
    }
    keep.push(...g);
  }
  return keep.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

// ---- The whole cleanup -------------------------------------------------------------------------------

export function cleanMidi(song, o = {}) {
  const bpm = o.bpm || song.bpm, beatsPerBar = o.beatsPerBar || song.beatsPerBar || 4;
  const divs = o.grid || [4], [lo, hi] = o.range || [36, 96];
  const maxSpan = o.maxSpan ?? 12, maxNotes = o.maxNotes ?? 4;
  const beat = 60 / bpm, bar = beatsPerBar * TPB, minLen = Math.round(TPB / Math.max(...divs));
  const report = { bpm, beatsPerBar, notesIn: song.notes.length };

  // 1. A rolled chord (each key a moment after the one before) becomes one strike.
  const roll = o.roll ?? 0.07;
  let rolled = 0, anchor = null, prevT = -1;
  const input = [...song.notes].sort((x, y) => x.t - y.t || x.midi - y.midi).map((n) => {
    if (anchor != null && n.t - prevT <= roll && n.t - anchor <= 0.2) {
      prevT = n.t;
      if (n.t - anchor > 0.03) rolled++;
      return { ...n, t: anchor, d: n.d + n.t - anchor };
    }
    anchor = prevT = n.t;
    return n;
  });
  report.rolledNotes = rolled;

  // 2. On the grid.
  const offset = gridOffset(input, beat / divs[0]);
  let moved = 0, worst = 0;
  let notes = input.map((n) => {
    const x = (n.t - offset) / beat, start = snapBeats(x, divs);
    const err = Math.abs(start / TPB - x) * beat;
    worst = Math.max(worst, err);
    if (err > 0.03) moved++;
    return { midi: n.midi, start, end: Math.max(start + minLen, snapBeats((n.t + n.d - offset) / beat, divs)), vel: n.vel };
  });
  Object.assign(report, { gridOffsetMs: Math.round(offset * 1000), movedOver30ms: moved, worstMoveMs: Math.round(worst * 1000) });

  // 3. Remove extra beats; add the rest before a pickup; drop whole empty bars at the start.
  for (const c of [...(o.cuts || [])].sort((a, b) => b.bar - a.bar || b.beat - a.beat)) {
    const from = ((c.bar - 1) * beatsPerBar + (c.beat - 1)) * TPB, len = Math.round(c.count * TPB);
    const inside = notes.filter((n) => n.start >= from && n.start < from + len).length;
    if (inside) throw new Error(`--cut ${c.bar}:${c.beat}:${c.count} would remove ${inside} notes. Cut only a place where no note starts.`);
    for (const n of notes) {
      if (n.start >= from + len) { n.start -= len; n.end -= len; } else if (n.end > from) n.end = Math.max(n.start + minLen, n.end - Math.min(len, n.end - from));
    }
  }
  const lead = Math.round((o.lead || 0) * TPB);
  const first = Math.min(...notes.map((n) => n.start));
  const shift = lead - Math.floor((first + lead) / bar) * bar;
  for (const n of notes) { n.start += shift; n.end += shift; }

  // 4. Into the keyboard range, one note for each key at one time.
  let folded = 0;
  for (const n of notes) {
    const was = n.midi;
    while (n.midi < lo) n.midi += 12;
    while (n.midi > hi) n.midi -= 12;
    if (n.midi !== was) folded++;
  }
  notes.sort((a, b) => a.start - b.start || a.midi - b.midi || b.end - a.end);
  const byKey = new Map();
  let doubles = 0;
  notes = notes.filter((n) => {
    const prev = byKey.get(n.midi);
    if (prev && prev.start === n.start) { doubles++; return false; } // the longer one came first
    if (prev && prev.end > n.start) prev.end = n.start; // the key must come up before it goes down again
    byKey.set(n.midi, n);
    return true;
  });
  for (const n of notes) n.end = Math.min(n.end, n.start + 2 * bar);
  Object.assign(report, { movedByOctaves: folded, doublesRemoved: doubles });

  // 5. Hands, then chords a hand can play.
  splitHands(notes, { maxSpan });
  const before = notes.length;
  notes = thinChords(notes, { maxSpan, maxNotes });
  report.removedFromChords = before - notes.length;

  const flat = new Set(notes.map((n) => Math.round(n.vel * 100)));
  if (flat.size === 1) for (const n of notes) n.vel = 0.7; // a transcription has one loudness for all notes
  const hands = { R: notes.filter((n) => n.hand === 'R'), L: notes.filter((n) => n.hand === 'L') };
  const end = Math.max(...notes.map((n) => n.end));
  Object.assign(report, {
    notesOut: notes.length, right: hands.R.length, left: hands.L.length,
    bars: Math.ceil(end / bar), seconds: Math.round((end / TPB) * beat),
    range: `${noteName(Math.min(...notes.map((n) => n.midi)))}-${noteName(Math.max(...notes.map((n) => n.midi)))}`,
    firstNote: `bar 1, beat ${Math.min(...notes.map((n) => n.start)) / TPB + 1}`,
    barCheck: barCheck(notes, beatsPerBar),
  });
  return { bpm, beatsPerBar, hands, notes, report };
}

/** For each group of 8 bars: how many bass strikes start on each eighth of the bar. */
export function barCheck(notes, beatsPerBar = 4) {
  const bar = beatsPerBar * TPB, slots = beatsPerBar * 2, rows = [];
  const strikes = new Map();
  for (const n of notes) strikes.set(n.start, Math.min(n.midi, strikes.get(n.start) ?? 127));
  const lows = [...strikes.values()].sort((a, b) => a - b);
  const bassLine = lows[Math.floor(lows.length * 0.3)]; // the lowest 30% of the strikes are "bass"
  const lastBar = Math.floor(Math.max(...strikes.keys()) / bar);
  for (let b0 = 0; b0 <= lastBar; b0 += 8) {
    const count = new Array(slots).fill(0);
    for (const [start, low] of strikes) {
      const b = Math.floor(start / bar);
      if (b < b0 || b >= b0 + 8 || low > bassLine || start % (TPB / 2)) continue;
      count[(start % bar) / (TPB / 2)]++;
    }
    rows.push(`bars ${String(b0 + 1).padStart(3)}-${String(Math.min(b0 + 8, lastBar + 1)).padEnd(3)}  ${count.map((c, k) => (k % 2 ? '' : '|') + String(c).padStart(2)).join(' ')}`);
  }
  return rows;
}

// ---- Command line ------------------------------------------------------------------------------------

function main(argv) {
  const files = [], o = { cuts: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === '--title') o.title = next();
    else if (a === '--bpm') o.bpm = Number(next());
    else if (a === '--grid') o.grid = next().split(',').map(Number);
    else if (a === '--lead') o.lead = Number(next());
    else if (a === '--cut') { const [bar, beat, count] = next().split(':').map(Number); o.cuts.push({ bar, beat, count }); }
    else if (a === '--range') o.range = next().split('-').map(noteNumber);
    else if (a === '--max-span') o.maxSpan = Number(next());
    else if (a === '--max-notes') o.maxNotes = Number(next());
    else if (a === '--beats-per-bar') o.beatsPerBar = Number(next());
    else if (a === '--roll') o.roll = Number(next());
    else if (a === '--report-only') o.reportOnly = true;
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}`);
    else files.push(a);
  }
  if (files.length < (o.reportOnly ? 1 : 2)) throw new Error('Use: node tools/clean-midi.mjs in.mid out.mid [options]. The top of this file lists the options.');
  const song = parseMidi(fs.readFileSync(files[0]));
  if (song.tempoChanges) console.warn(`The file has ${song.tempoChanges} tempo changes. Only the first tempo is used.`);
  const out = cleanMidi(song, o);
  const { barCheck: rows, ...r } = out.report;
  console.log(Object.entries(r).map(([k, v]) => `${k}: ${v}`).join('\n'));
  console.log(`bass strikes on each eighth of the bar (| = a beat):\n  ${rows.join('\n  ')}`);
  if (!o.reportOnly) {
    fs.writeFileSync(files[1], writeMidi({ title: o.title || song.name || 'Song', bpm: out.bpm, beatsPerBar: out.beatsPerBar, hands: out.hands }));
    console.log(`wrote ${files[1]}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}
