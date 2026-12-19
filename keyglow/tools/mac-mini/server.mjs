#!/usr/bin/env node
// Keyglow web server. Runs on the Mac mini (port 4370, LaunchAgent
// com.saeed.keyglow) and serves the web app. No dependencies, no login,
// nothing stored: profiles, progress and calibration stay in each browser.
//
// It also gives Saeed's own songs (the MIDI files in ./songs) to the app, but
// only to devices on the home network. See "Songs" below.
//
//   node server.mjs            on the mini: serves ./web
//   node tools/mac-mini/server.mjs   in the repo: serves app/src/main/assets/web
//
// PORT, HOST, KEYGLOW_WEB and KEYGLOW_SONGS change the port, the address and the folders.

import http from 'node:http';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEPLOYED = path.join(HERE, 'web');
const IN_REPO = path.join(HERE, '..', '..', 'app', 'src', 'main', 'assets', 'web');
const ROOT = path.resolve(process.env.KEYGLOW_WEB || (fs.existsSync(DEPLOYED) ? DEPLOYED : IN_REPO));
const PORT = Number(process.env.PORT || 4370);
const HOST = process.env.HOST || '127.0.0.1';
const SONGS = path.resolve(process.env.KEYGLOW_SONGS || path.join(HERE, 'songs'));

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
};
// The app has no build step, so its files keep their names between versions.
// Cloudflare changes "no-cache" on .js and .css to 4 hours; "no-store" passes
// through. Code is small, so the browser gets it fresh each time. Samples,
// fonts and the model are checked with an ETag and come from the cache.
const CODE = new Set(['.html', '.js', '.css', '.json']);

function send(res, code, body, headers = {}) {
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(body);
}

// The file for a request path, or null when the path leaves the web folder,
// names a hidden file or cannot be decoded.
function resolve(urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (rel.includes('\0') || rel.split('/').some((part) => part.startsWith('.'))) return null;
  const file = path.join(ROOT, rel);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return null;
  return file;
}

// ---- Songs -------------------------------------------------------------------------------------------
//
// The songs are under copyright, so the internet must not get them. A request that comes through the
// Cloudflare tunnel carries the visitor's address in cf-connecting-ip. The songs go out only when that
// address is the home's own public address, which the mini asks Cloudflare for. A request without that
// header gets songs only when it was made on this machine: no Cloudflare header, and a loopback host
// name. So if the header ever goes missing on the way, nobody gets a song. Each request goes into the
// log with the visitor's address and what asked (the tablet app, or the browser's name for itself).
// KEYGLOW_HOME_IP fixes the home address for tests.

const APP_ORIGIN = 'https://appassets.androidplatform.net'; // the tablet app's pages
let home = { ip: null, at: 0 };

async function homeIp() {
  if (process.env.KEYGLOW_HOME_IP) return process.env.KEYGLOW_HOME_IP;
  if (home.ip && Date.now() - home.at < 10 * 60_000) return home.ip;
  try {
    const r = await fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(5000) });
    const ip = /^ip=(.+)$/m.exec(await r.text())?.[1];
    if (ip) home = { ip, at: Date.now() };
  } catch { return null; } // no answer: nobody from outside gets a song
  return home.ip;
}

const songFiles = () => {
  try { return fs.readdirSync(SONGS).filter((f) => !f.startsWith('.') && /\.midi?$/i.test(f)).sort(); } catch { return []; }
};

async function songs(req, res, pathname) {
  const visitor = req.headers['cf-connecting-ip'];
  // Never cache: a cached copy would reach people outside the home.
  const headers = { 'cache-control': 'private, no-store', 'access-control-allow-origin': APP_ORIGIN, vary: 'origin' };
  const onThisMachine = !visitor && !req.headers['cf-ray'] && /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host || '');
  const allowed = onThisMachine || (!!visitor && visitor === (await homeIp()));
  const asker = req.headers.origin === APP_ORIGIN ? 'the tablet app' : String(req.headers['user-agent'] || 'unknown').replace(/[^\x20-\x7e]/g, '?').slice(0, 120);
  console.log(`${new Date().toISOString()} ${pathname} for ${visitor || (onThisMachine ? 'this machine' : 'no address')}: ${allowed ? 'allowed' : 'refused'} (${asker})`);
  if (!allowed) return send(res, 403, 'The songs are for the home network only.', headers);
  if (pathname === '/songs/') {
    const list = songFiles().map((file, i) => {
      const data = fs.readFileSync(path.join(SONGS, file));
      return { name: file.replace(/\.midi?$/i, ''), id: i, hash: createHash('sha256').update(data).digest('hex').slice(0, 16) };
    });
    return send(res, 200, JSON.stringify(list), { ...headers, 'content-type': 'application/json' });
  }
  // A song is asked for by its number in the list: no file name from the request reaches the disk.
  const n = /^\/songs\/(\d{1,4})$/.exec(pathname);
  const file = n && songFiles()[Number(n[1])];
  if (!file) return send(res, 404, 'Not found', headers);
  send(res, 200, fs.readFileSync(path.join(SONGS, file)), { ...headers, 'content-type': 'application/octet-stream' });
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { allow: 'GET, HEAD' });
  const { pathname, search } = new URL(req.url, 'http://keyglow');
  if (pathname === '/healthz') return send(res, 200, 'ok');
  // The microphone needs https. Cloudflare says when a visitor came by plain http.
  if (req.headers['x-forwarded-proto'] === 'http' && /^[a-z0-9.-]+$/i.test(req.headers.host || '')) {
    return send(res, 301, '', { location: `https://${req.headers.host}${pathname}${search}` });
  }
  if (pathname.startsWith('/songs/')) return songs(req, res, pathname).catch(() => send(res, 500, 'Could not read the songs'));

  let file = resolve(pathname);
  if (!file) return send(res, 404, 'Not found');
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) {
      if (!pathname.endsWith('/')) return send(res, 301, '', { location: pathname + '/' });
      file = path.join(file, 'index.html');
      return fs.stat(file, (e2, st2) => (e2 ? send(res, 404, 'Not found') : serve(req, res, file, st2)));
    }
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    serve(req, res, file, st);
  });
});

function serve(req, res, file, st) {
  const ext = path.extname(file).toLowerCase();
  const headers = {
    'content-type': TYPES[ext] || 'application/octet-stream',
    'x-content-type-options': 'nosniff',
  };
  if (CODE.has(ext)) {
    headers['cache-control'] = 'no-store';
  } else {
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    headers['cache-control'] = 'no-cache';
    headers.etag = etag;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  }
  headers['content-length'] = st.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error(`No index.html in ${ROOT}`);
  process.exit(1);
}
server.listen(PORT, HOST, () => console.log(`Keyglow: ${ROOT} at http://${HOST}:${PORT}`));
