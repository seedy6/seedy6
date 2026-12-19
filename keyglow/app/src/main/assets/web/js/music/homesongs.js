// Saeed's own songs come from the Mac mini at home. The app looks for new MIDI files when it starts,
// when the player returns to it and on "Check now", and adds them to "My songs". The mini gives them only to devices on the home network, so away from
// home this finds nothing and says nothing. A song that the player deletes stays deleted.
import { store, library } from '../store.js';
import * as T from './transcribe.js';

export const HOME_SONGS = 'https://keyglow.islampoems.com/songs/';

export const homeSongId = (name) => 'home-' + name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

/** Which songs of the mini's list are new or changed since this device last took them. */
export const newSongs = (list, seen) => list.filter((s) => seen[homeSongId(s.name)] !== s.hash);

async function toSong(buf, name) {
  const m = await T.midiToNotes(buf);
  const tempo = m.bpm ? Math.round(m.bpm) : null;
  const r = T.arrange(m.notes, { tempo, beatsPerBar: m.beatsPerBar, handsFromTracks: m.handsFromTracks });
  if (!r.notes.length) throw new Error(`${name} has no notes`);
  return { ...T.buildSong({ title: name, notes: r.notes, bpm: tempo || r.tempo.bpm, beatsPerBar: m.beatsPerBar, source: 'midi' }), id: homeSongId(name), composer: 'From home' };
}

let looking = false;

/** One look at a time: a start, a return to the app and "Check now" can come close together. */
export async function checkHomeSongs(options) {
  if (looking) return 0;
  looking = true;
  try { return await fetchHomeSongs(options); } finally { looking = false; }
}

/** → the number of songs added or renewed. */
export async function fetchHomeSongs({ base = HOME_SONGS, fetcher = fetch, convert = toSong, songs = library } = {}) {
  const get = async (url) => {
    const r = await fetcher(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`${r.status} from ${url}`);
    return r;
  };
  let list;
  try { list = await (await get(base)).json(); } catch { return 0; } // away from home, or offline
  let added = 0;
  for (const item of newSongs(list, store.get('homeSongs', {}))) {
    try {
      await songs.put(await convert(await (await get(base + item.id)).arrayBuffer(), item.name));
      store.update('homeSongs', {}, (seen) => ({ ...seen, [homeSongId(item.name)]: item.hash }));
      added++;
    } catch (e) { console.warn('Home song', item.name, e); } // try again at the next start
  }
  return added;
}
