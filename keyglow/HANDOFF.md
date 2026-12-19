# Keyglow: handover

Everything a new Claude Code session needs to carry on with Keyglow, the keyboard-learning app for
Saeed's Android tablet. Written when the work moved from a cloud session to Saeed's MacBook
(16 December 2026). Read `README.md` next for what the app does and how it is built.

## Where things stand

- **Branch:** `claude/keyboard-learning-android-app-rkkj93` in `seedy6/seedy6`. Not merged into the default
  branch yet; when Saeed is happy, open a pull request (he has not asked for one so far).
- **Builds:** every push touching `keyglow/**` runs `.github/workflows/keyglow.yml`: Node tests, then the APK,
  published to the `keyglow-latest` release with `keyglow-web.zip` and `version.json`. Install link:
  https://github.com/seedy6/seedy6/releases/download/keyglow-latest/keyglow.apk
- **On the tablet:** Saeed is about to install the latest APK (the first one with the updater). Nothing has been
  tried on the real tablet with the real keyboard yet. His first report was about calibration: keys came in a
  jumping order and noise kept interrupting. That is fixed (left to right, noise-tolerant, pause and resume) but
  not yet confirmed on his keyboard.

## Updates reach the tablet by themselves — mind what you change

`Updater.kt` compares two hashes from `version.json` with the ones baked into the installed APK:

- **web** = everything under `app/src/main/assets/web/`. A change here is downloaded and used silently from the
  next start (or after "Restart" on the banner). This is how almost every fix should ship.
- **native** = every other file under `keyglow/` except `*.md`, `art/`, `tools/`, `tests/`, `package.json`.
  A change here makes every installed copy download a new APK and show an Install banner (one tap; Android asks
  for a one-time permission the first time). Only change these files when the Android side really must change.

Before pushing, compare the native hash with the published one; they should match unless you meant to ship a new APK:

```sh
git ls-files -s -- . ':!app/src/main/assets/web' ':!*.md' ':!art' ':!tools' ':!tests' ':!package.json' | sha256sum | cut -c1-16
curl -sL https://github.com/seedy6/seedy6/releases/download/keyglow-latest/version.json
```

The Android updater itself compiled in CI but has not yet run on a real device. The first web-only push after
Saeed installs is its first real test: a "Keyglow has been updated" banner should appear on the home screen.

## Working on it on the Mac

```sh
cd keyglow
node --test tests/*.test.mjs                          # 44 tests: songs, lessons, scoring rules
cd app/src/main/assets/web && python3 -m http.server 8765   # open http://localhost:8765 in Chrome
```

In a desktop browser the app runs fully (computer keys A W S E D F… play C4 upwards; the microphone works too).
`window.__kgTest` exposes `emit`, `nav` and `micBackend` for scripted tests; `window.__kgSession` is the running
play session. There is no build step; the vendor bundles in `js/vendor/` were made with esbuild from
`tools/bp-entry.js` and `tools/ui-entry.js`.

**Detector evaluations** need piano recordings decoded to raw audio:

```sh
tools/fetch-test-audio.sh                                   # needs node and ffmpeg (brew install node ffmpeg)
KEYGLOW_PCM=~/.keyglow-test-audio/v12 node tools/eval-calibration.mjs   # 61-key calibration, six rooms
KEYGLOW_PCM=~/.keyglow-test-audio/v12 node tools/eval-realworld.mjs     # detection, nine rooms (~2 min)
KEYGLOW_PCM=~/.keyglow-test-audio/v12 node tools/eval-detector.mjs --calibrated
```

Latest numbers: calibration 365/366 keys recorded from the right strike, every deliberate wrong-key slip turned
away, ~70 s for 61 keys. Detection: 97% of notes heard uncalibrated, 99% calibrated; in lessons ~97% of what it
reports is right. Weak spot: loud talking right next to the tablet in free play (a quarter to two fifths of
reported notes false). `tools/eval-transcribe.mjs` does not run under plain Node (tf.js picks its Node
environment); test MP3 import in a browser instead (Playwright + Chromium; see below).

**Browser tests** used Playwright with Chromium's fake microphone, which can play a WAV file:
`--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<file>.wav%noloop`.
`tests/channel.mjs` and `tests/helpers.mjs` render piano phrases through a simulated tablet microphone and room,
which is how those WAVs were made.

## The MacBook and the Mac mini

The MacBook Air is the base for the work (set up 16 December 2026):

- The Keyglow checkout is `~/seedy6-keyglow` (a git worktree of `~/seedy6`, on the Keyglow branch).
  `~/seedy6` stays on the Fire Stick branch. Do not change it.
- `~/Keyglow/mp3s` holds Saeed's MP3 files. `~/Keyglow/songs` holds the songs made from them.
  These folders are outside the repository. Copyrighted music stays there.

The Mac mini serves the web app, the same way as Saeed's other apps there:

- Folder: `~/apps/keyglow` on the mini (`server.mjs`, `install.sh`, the plist, and `web/`).
- Server: `tools/mac-mini/server.mjs`. It has no dependencies. It listens on `127.0.0.1:4370`.
- Service: LaunchAgent `com.saeed.keyglow`. Logs are in `~/Library/Logs/keyglow/` on the mini.
- Deploy from the MacBook: `tools/mac-mini/sync.sh`. It runs the tests, copies the web app and the
  server to the mini (`saeed@100.84.1.18`, Tailscale), then runs `install.sh` there.
- The mini gets the checkout as it is. A push to GitHub does not update the mini. Run `sync.sh`.
- All files for the mini are in `tools/`. That folder is not in the "native" hash, so a change
  there does not make a new APK update.
- Address: https://keyglow.islampoems.com (added 16 December 2026). It is public and has no login.
  Each browser keeps its own profiles, progress and calibration. The tablet app does not use this
  address: it has its own copy of the web app and updates from the GitHub release.
- The address is one ingress rule in the mini's live tunnel config,
  `~/Cortana/Stage 0/pocketbase/cloudflared/config.yml` (port 4370, above the 404 rule). The backup
  from before the change is `config.yml.bak.20261216-120510` in the same folder.
- The server sends `no-store` for code files, because Cloudflare keeps `.js` and `.css` for 4 hours
  if it can. Cloudflare keeps the piano samples for 4 hours. A plain `http` visit goes to `https`,
  because the microphone needs it.
- Never put private files in `~/apps/keyglow/web` on the mini. The server shows all files there.
- The mini has 8 GB of memory. Heavy jobs there stop the other apps. Keep MP3 transcription on
  the MacBook, or run it at low priority (`taskpolicy -b`).

## Songs from Saeed's files

Saeed downloads sets from the internet: an MP3, a MIDI file and a PDF for each song. The MIDI file
is the useful part. Most of these MIDI files are machine transcriptions: one track, no hands, notes
below a 61-key keyboard, and sometimes an extra beat of pause that moves every later bar line.

- The source sets are in `~/Keyglow/mp3s/<song>/`. The finished songs are in `~/Keyglow/songs/`.
- `tools/clean-midi.mjs` makes a clean file: notes on the beat grid, inside the keyboard range
  (default C2 to C7), one track for each hand, chords that one hand can play. The top of the file
  lists the options. It prints where the bass notes fall in the bar: use that to find a pickup
  (`--lead`) or an extra beat (`--cut`).
- `~/Keyglow/songs/make-songs.sh` holds the options for each song. Run it to make all songs again.
  Set `RANGE` there if Saeed's keyboard has more than 61 keys (not confirmed yet).
- Check each song in a browser: open the app, then call
  `window.__kgSharedFile({ url, name })` with a URL that serves the file (a local server with an
  `Access-Control-Allow-Origin: *` header). The Import screen must show two hands and the correct tempo.
- These songs are under copyright. Do not put them in this repository or in the Mac mini's web folder.
- The app gets them by itself. `tools/mac-mini/sync.sh` copies `~/Keyglow/songs/*.mid` to
  `~/apps/keyglow/songs` on the mini. At each start, at each return to the app and on "Check now",
  the app asks `https://keyglow.islampoems.com/songs/`
  and adds new or changed songs to "My songs" (`js/music/homesongs.js`). A deleted song stays deleted.
- The server gives the songs only to the home network: the visitor's address must be the home's own
  public address. Keep `cache-control: private, no-store` on these replies, because Cloudflare caches
  `.mid` files by default.
- To add a song: put its clean MIDI file in `~/Keyglow/songs`, then run `sync.sh`.
- First songs (16 December 2026): Blue Bird (short), 150 bpm; Blue Bird (full), 100 bpm, a slow
  version; Sadness and Sorrow, 50 bpm. Not yet played by Saeed.

## Decisions to keep

- The repository is **public**. Only public-domain songs (classical, traditional, Keyglow originals) go into the
  built-in library (`js/music/songs.js`). Copyrighted songs Saeed wants to learn stay private: either he imports
  them on the tablet (Import MP3 takes MP3 and MIDI), or a cleaned-up MIDI is made for him to import.
- Plain words in the UI; kids mode and adult mode both stay supported in every screen.
- The detector's "learn as you play" mode exists (`tuning.adapt`) but is off: it showed no clear gain in testing.

## What Saeed has asked about next

1. **His own MP3s.** He wants to send MP3s to turn into songs. Ask which songs they are. Solo piano/keyboard
   recordings transcribe well; full band recordings do not (a piano cover or a MIDI file is better). Transcribe
   with the app's own pipeline (`js/music/transcribe.js`: Basic Pitch, then `arrange()` for tempo, hands and
   melody/easy/full) in a browser, check the result, then add to the library (public domain only) or hand back MIDI.
2. **The MacBook as the base.** Keep MP3s, generated songs and anything else Keyglow-related on the Mac. A
   "Keyglow hub" was discussed (on the Mac mini, or now the MacBook): a folder of MP3/MIDI files the hub
   transcribes and serves to the app over home Wi-Fi, plus backup of profiles, progress and calibration. Not
   started. It needs a small server (the Fire Stick project's `firestick-home/mac-mini/tv_feed.py` is the house
   pattern), a hub-address setting in the app, and a native change so the app may reach plain-http addresses on
   the home network (this means one APK update, see above). Ask Saeed before building it.
3. **Feedback from the tablet.** When he reports problems, the most likely areas are the microphone permission,
   detection sensitivity on his keyboard, and the updater's first run.
