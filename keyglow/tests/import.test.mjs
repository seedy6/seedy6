import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange } from '../app/src/main/assets/web/js/music/transcribe.js';
import { TPB, parseMidi, writeMidi, cleanMidi, snapBeats, splitHands, thinChords, noteNumber, noteName } from '../tools/clean-midi.mjs';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

// ---- The app's import ---------------------------------------------------------------------------------

test('a MIDI import keeps a pickup at its place in the bar', () => {
  // 120 bpm: a beat is 0.5 s. Three pickup notes on beats 3.5, 4 and 4.5, then the first full bar.
  const raw = [1.25, 1.5, 1.75, 2, 2.5, 3].map((t, i) => ({ midi: 60 + i, t, d: 0.2, vel: 0.7, track: 0 }));
  const { notes } = arrange(raw, { tempo: 120, beatsPerBar: 4 });
  near(notes[0].t, 1.25);
  near(notes[3].t, 2); // the start of bar 2
});

test('a MIDI import removes whole empty bars at the start, and nothing else', () => {
  // Two empty bars (4 s at 120 bpm), then a note on beat 2 of the third bar.
  const raw = [4.5, 5, 6].map((t, i) => ({ midi: 60 + i, t, d: 0.2, vel: 0.7, track: 0 }));
  const { notes } = arrange(raw, { tempo: 120, beatsPerBar: 4 });
  near(notes[0].t, 0.5);
  near(notes[2].t, 2);
  const waltz = arrange(raw, { tempo: 120, beatsPerBar: 3 }).notes; // bars of 1.5 s: three are empty
  near(waltz[0].t, 0);
});

test('a recording (no known beat) still starts just after zero', () => {
  const raw = [3.3, 3.8, 4.4, 5].map((t, i) => ({ midi: 60 + i, t, d: 0.3, vel: 0.7 }));
  const { notes } = arrange(raw, {});
  near(notes[0].t, 0.2);
});

// ---- tools/clean-midi.mjs -----------------------------------------------------------------------------

/** A one-track file like a machine transcription: seconds in, MIDI bytes out. */
function rawFile(notes, bpm = 100) {
  const toTick = (s) => Math.round((s * bpm * TPB) / 60);
  return parseMidi(writeMidi({ title: 'raw', bpm, hands: { R: notes.map(([midi, t, d]) => ({ midi, start: toTick(t), end: toTick(t + d), vel: 0.4 })) } }));
}

test('note names', () => {
  assert.equal(noteNumber('C2'), 36);
  assert.equal(noteNumber('C7'), 96);
  assert.equal(noteName(61), 'C#4');
});

test('a MIDI file comes back as it was written', () => {
  const hands = {
    R: [{ midi: 72, start: 0, end: 240, vel: 0.7 }, { midi: 72, start: 240, end: 480, vel: 0.7 }, { midi: 76, start: 480, end: 960, vel: 0.5 }],
    L: [{ midi: 48, start: 0, end: 960, vel: 0.7 }],
  };
  const song = parseMidi(writeMidi({ title: 'Round trip', bpm: 90, beatsPerBar: 3, hands }));
  assert.equal(song.name, 'Round trip');
  near(song.bpm, 90, 0.01);
  assert.equal(song.beatsPerBar, 3);
  assert.equal(song.notes.length, 4);
  assert.deepEqual([...new Set(song.notes.map((n) => n.track))].sort(), [1, 2]);
  const again = song.notes.filter((n) => n.midi === 72);
  near(again[1].t, 60 / 90 / 2, 1e-3); // the same key twice in a row stays two notes
  near(again[0].d, 60 / 90 / 2, 1e-3);
});

test('times snap to sixteenths, or to triplets when asked', () => {
  assert.equal(snapBeats(1.26, [4]), TPB + TPB / 4);
  assert.equal(snapBeats(1.34, [4]), TPB + TPB / 4);
  assert.equal(snapBeats(1.34, [4, 6]), TPB + TPB / 3);
  assert.equal(snapBeats(1.97, [4, 6]), 2 * TPB);
});

test('notes a little off the beat go onto the beat', () => {
  // 100 bpm: a sixteenth is 0.15 s. Every note is up to 12 ms early or late.
  const jitter = [0.004, -0.008, 0.012, -0.003, 0.009, -0.011, 0.002, -0.006];
  const { notes, report } = cleanMidi(rawFile(jitter.map((j, i) => [60 + i, 0.3 * i + 0.02 + j, 0.28])));
  assert.deepEqual(notes.map((n) => n.start), jitter.map((_, i) => i * (TPB / 2)));
  assert.ok(report.worstMoveMs <= 15);
});

test('a rolled chord becomes one strike', () => {
  const { notes } = cleanMidi(rawFile([[48, 0, 1], [55, 0.05, 1], [60, 0.1, 1], [64, 0.15, 1], [72, 0.6, 0.3], [74, 0.75, 0.3]]));
  assert.deepEqual(notes.map((n) => n.start), [0, 0, 0, 0, TPB, TPB * 1.25]);
});

test('--lead puts a pickup before the first bar line; whole empty bars go', () => {
  const pickup = cleanMidi(rawFile([[60, 0, 0.3], [62, 0.3, 0.3], [64, 0.6, 0.3], [65, 0.9, 0.6]]), { lead: 2.5 });
  assert.equal(pickup.notes[0].start, 2.5 * TPB);
  assert.equal(pickup.notes[3].start, 4 * TPB); // the first full bar
  const late = cleanMidi(rawFile([[60, 5.4, 0.3], [62, 6, 0.3]])); // 9 beats of silence at 100 bpm
  assert.equal(late.notes[0].start, TPB);
});

test('--cut removes an extra beat and keeps what comes before it', () => {
  // Bar 1 has a note on each beat. Bar 2 beat 1 is empty: the next notes are one beat late.
  const song = rawFile([[60, 0, 0.5], [62, 0.6, 0.5], [64, 1.2, 0.5], [65, 1.8, 1.5], [67, 3.0, 0.5], [69, 3.6, 0.5]]);
  const { notes } = cleanMidi(song, { cuts: [{ bar: 2, beat: 1, count: 1 }] });
  assert.deepEqual(notes.map((n) => n.start), [0, 1, 2, 3, 4, 5].map((b) => b * TPB));
  assert.equal(notes[3].end, 4.5 * TPB); // the held note was 2.5 beats long; it loses the beat that was cut
  assert.throws(() => cleanMidi(song, { cuts: [{ bar: 1, beat: 2, count: 1 }] }), /would remove 1 notes/);
});

test('notes move into the keyboard range and a key is struck once', () => {
  const { notes, report } = cleanMidi(rawFile([[30, 0, 0.5], [42, 0, 0.5], [100, 0.6, 0.5], [60, 1.2, 0.3], [60, 1.2, 0.6]]));
  assert.deepEqual(notes.map((n) => n.midi), [42, 88, 60]); // F#1 joins F#2; E7 comes down to E6
  assert.equal(report.movedByOctaves, 2);
  assert.equal(report.doublesRemoved, 2);
  assert.equal(notes[2].end - notes[2].start, TPB); // the longer of the two doubles stays
});

test('low notes go to the left hand and high notes to the right; then each hand can reach its chord', () => {
  const strike = (start, ...midis) => midis.map((midi) => ({ midi, start, end: start + TPB, vel: 0.7 }));
  const notes = thinChords(splitHands([...strike(0, 38, 50, 62, 66, 69), ...strike(TPB, 45), ...strike(2 * TPB, 74), ...strike(3 * TPB, 43, 55, 59, 62, 67, 71, 74)]));
  const hand = (start, h) => notes.filter((n) => n.start === start && n.hand === h).map((n) => n.midi);
  assert.deepEqual(hand(0, 'L'), [38, 50]);
  assert.deepEqual(hand(0, 'R'), [62, 66, 69]);
  assert.deepEqual(hand(TPB, 'L'), [45]);
  assert.deepEqual(hand(2 * TPB, 'R'), [74]);
  assert.deepEqual(hand(3 * TPB, 'L'), [43, 55]);
  assert.deepEqual(hand(3 * TPB, 'R'), [62, 67, 71, 74]); // B3 is out of reach below the tune
});

test('a chord that is too large keeps the tune on top and the bass below', () => {
  const chord = (hand, ...midis) => midis.map((midi) => ({ midi, hand, start: 0, end: TPB, vel: 0.7 }));
  const right = thinChords(chord('R', 55, 60, 64, 67, 72, 76)).map((n) => n.midi); // 21 semitones, 6 notes
  assert.equal(right[right.length - 1], 76);
  assert.ok(right.length <= 4 && 76 - right[0] <= 12);
  const left = thinChords(chord('L', 36, 43, 48, 52, 55)).map((n) => n.midi);
  assert.equal(left[0], 36);
  assert.ok(left.length <= 4 && left[left.length - 1] - 36 <= 12);
});

test('the cleaned file gives Keyglow two hands on the beat', () => {
  // A small tune with a bass, read at 100 bpm, with a pickup of one beat.
  const raw = rawFile([[67, 0.01, 0.5], [72, 0.6, 0.5], [48, 0.61, 1.1], [76, 1.2, 0.5], [74, 1.81, 0.5], [43, 1.8, 1.1], [72, 2.4, 1.1]]);
  const out = cleanMidi(raw, { lead: 3 });
  const file = parseMidi(writeMidi({ title: 'Tune', bpm: out.bpm, hands: out.hands }));
  const tracks = [...new Set(file.notes.map((n) => n.track))];
  assert.equal(tracks.length, 2);
  const avg = (t) => { const ns = file.notes.filter((n) => n.track === t); return ns.reduce((a, n) => a + n.midi, 0) / ns.length; };
  const [hi, lo] = avg(tracks[0]) > avg(tracks[1]) ? tracks : [tracks[1], tracks[0]];
  const { notes } = arrange(file.notes, { tempo: Math.round(file.bpm), beatsPerBar: file.beatsPerBar, handsFromTracks: { [hi]: 'R', [lo]: 'L' } });
  assert.deepEqual(notes.filter((n) => n.hand === 'L').map((n) => n.midi), [48, 43]);
  near(notes[0].t, 1.8, 1e-3); // the pickup is on beat 4 of the first bar
  for (const n of notes) near(n.t / 0.6, Math.round(n.t / 0.6), 1e-3); // every note is on a beat
});
