import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fetchHomeSongs, checkHomeSongs, homeSongId, newSongs } from '../app/src/main/assets/web/js/music/homesongs.js';

const SERVER = fileURLToPath(new URL('../tools/mac-mini/server.mjs', import.meta.url));
const HOME = '203.0.113.7', AWAY = '198.51.100.9'; // addresses kept for documentation

/** The real server on a free port, with a folder of made-up songs. */
async function start(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kg-songs-'));
  fs.writeFileSync(path.join(dir, 'Tune B.mid'), 'MThd-b');
  fs.writeFileSync(path.join(dir, 'Tune A.mid'), 'MThd-a');
  fs.writeFileSync(path.join(dir, 'make-songs.sh'), 'secret');
  fs.writeFileSync(path.join(dir, '.hidden.mid'), 'secret');
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn(process.execPath, [SERVER], { env: { ...process.env, PORT: String(port), KEYGLOW_SONGS: dir, KEYGLOW_HOME_IP: HOME } });
  t.after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => { proc.stdout.once('data', resolve); proc.once('exit', () => reject(new Error('the server stopped'))); });
  const base = `http://127.0.0.1:${port}`;
  return { base, dir, get: (p, visitor) => fetch(base + p, { headers: visitor ? { 'cf-connecting-ip': visitor } : {} }) };
}

test('a device on the home network gets the list and the songs, and nothing is cached', async (t) => {
  const s = await start(t);
  const res = await s.get('/songs/', HOME);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://appassets.androidplatform.net');
  const list = await res.json();
  assert.deepEqual(list.map((x) => x.name), ['Tune A', 'Tune B']); // no script, no hidden file
  const song = await s.get('/songs/1', HOME);
  assert.equal(await song.text(), 'MThd-b');
  assert.equal(song.headers.get('cache-control'), 'private, no-store');
});

test('the internet gets no song and no list', async (t) => {
  const s = await start(t);
  for (const p of ['/songs/', '/songs/0', '/songs/1']) {
    const res = await s.get(p, AWAY);
    assert.equal(res.status, 403, p);
    assert.doesNotMatch(await res.text(), /Tune|MThd/);
  }
});

test('a request from outside without a visitor address gets nothing', async (t) => {
  const s = await start(t);
  const status = (headers) => new Promise((resolve, reject) => {
    http.get(s.base + '/songs/', { headers }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  assert.equal(await status({ host: 'keyglow.islampoems.com' }), 403);
  assert.equal(await status({ 'cf-ray': 'abc' }), 403);
  assert.equal(await status({}), 200); // a check made on the mini itself
});

test('only a song number reaches a file', async (t) => {
  const s = await start(t);
  for (const p of ['/songs/2', '/songs/make-songs.sh', '/songs/Tune%20A.mid', '/songs/0/x', '/songs/%2e%2e%2fserver.mjs']) {
    assert.equal((await s.get(p, HOME)).status, 404, p);
  }
});

// ---- The app's side -----------------------------------------------------------------------------------

/** A mini that holds these songs: { name: hash }. */
function fakeMini(songs) {
  const names = Object.keys(songs);
  return async (url) => ({
    ok: true,
    json: async () => names.map((name, id) => ({ name, id, hash: songs[name] })),
    arrayBuffer: async () => new TextEncoder().encode(names[Number(url.split('/').pop())]).buffer,
  });
}
const convert = async (buf, name) => ({ id: homeSongId(name), title: name, from: new TextDecoder().decode(buf) });

test('the app takes each new or changed song once, and a deleted song stays deleted', async () => {
  const saved = new Map();
  const songs = { put: async (song) => { saved.set(song.id, song); } };
  const run = (mini) => fetchHomeSongs({ base: '/songs/', fetcher: fakeMini(mini), convert, songs });
  assert.equal(await run({ 'My Tune': '1', Other: '1' }), 2);
  assert.equal(saved.get('home-my-tune').from, 'My Tune');
  saved.delete('home-other'); // the player deletes it
  assert.equal(await run({ 'My Tune': '1', Other: '1' }), 0);
  assert.equal(saved.has('home-other'), false);
  assert.equal(await run({ 'My Tune': '2', Other: '1' }), 1); // the file changed on the mini
  assert.equal(saved.size, 1);
});

test('away from home the app finds nothing and reports no error', async () => {
  const songs = { put: async () => { throw new Error('nothing to put'); } };
  assert.equal(await fetchHomeSongs({ fetcher: async () => ({ ok: false, status: 403 }), convert, songs }), 0);
  assert.equal(await fetchHomeSongs({ fetcher: async () => { throw new TypeError('offline'); }, convert, songs }), 0);
});

test('a song that fails comes again at the next start', async () => {
  let broken = true;
  const songs = { put: async () => { if (broken) throw new Error('disk full'); } };
  const run = () => fetchHomeSongs({ base: '/songs/', fetcher: fakeMini({ Retry: '1' }), convert, songs });
  assert.equal(await run(), 0);
  broken = false;
  assert.equal(await run(), 1);
});

test('two looks at the same time take each song once', async () => {
  let puts = 0;
  const options = { base: '/songs/', fetcher: fakeMini({ Twice: '1' }), convert, songs: { put: async () => { puts++; } } };
  assert.deepEqual(await Promise.all([checkHomeSongs(options), checkHomeSongs(options)]), [1, 0]);
  assert.equal(puts, 1);
  assert.equal(await checkHomeSongs(options), 0); // the next look works again, and finds nothing new
});

test('newSongs compares by name and content', () => {
  const list = [{ name: 'A B', hash: 'x' }, { name: 'C', hash: 'y' }];
  assert.deepEqual(newSongs(list, { 'home-a-b': 'x', 'home-c': 'old' }), [list[1]]);
});
