# Keyglow: learn the keyboard on an Android tablet

Keyglow listens to your keyboard through the tablet's microphone (or a USB/Bluetooth MIDI cable). It shows the
notes falling onto a glowing on-screen keyboard and teaches you step by step, with levels, stars, streaks and
achievements. It has a **Kids mode** (bright, playful, with Pip the bird, gentle scoring) and an **Adult mode**
(sleek dark look, timing scores, every song open).

## Install on the tablet

On the Android tablet, open this link in the browser and install the APK:

**https://github.com/seedy6/seedy6/releases/download/keyglow-latest/keyglow.apk**

Android will ask you to allow installs from the browser the first time. Every push to `keyglow/` rebuilds the
APK at the same link, signed with the same key, so new versions install over the old one.

### Updates

Keyglow keeps itself up to date (see `Updater.kt`). Each time it starts (at most once an hour) it asks GitHub
whether there is a newer build and downloads it in the background:

- **Most updates** change only the app's web files (screens, songs, lessons, the note detector). These are used
  from the next start with no install at all, or straight away if you tap **Restart** on the banner. Profiles,
  progress and calibration are untouched.
- **Updates to the Android side** download a new APK, and a banner offers **Install**. The first time, Android asks
  you to allow Keyglow to install apps (one switch in Settings) and to confirm. On Android 12 and later, later
  updates of this kind can go through without asking.

**Settings → Updates** shows what was found, the running build, and a **Check now** button. The banner never
appears during a song, lesson or calibration.

## What's inside

| | |
| --- | --- |
| **Hearing your keyboard** | The microphone's sound is matched against a "fingerprint" of every key. It handles single notes, chords and both hands, with about 50–60 ms delay, and keeps working with a fan running, quiet playing or an echoey room. A first-run **sound check** confirms it can hear you, and **Calibrate** records your own keyboard in your room: you play the keys left to right, one after another (about a minute for 61 keys), sounds that are not the glowing key are ignored, and you can pause and carry on later. A MIDI cable is detected automatically and is exact. |
| **Course** | 7 units, 25 lessons: finding middle C, finger numbers, C position, rhythm, note reading (treble and bass), the left hand, hands together, chords, scales with thumb-under, sharps, minor keys, then Beethoven, Mozart, Bach and Pachelbel. Lessons unlock one by one. |
| **Songs** | 28 public-domain songs at levels 1–5, from *Hot Cross Buns* to Bach's *Prelude in C*, most with both hands. You can choose the hands, the speed and the mode for each song. |
| **Modes** | **Learn** waits for you at every note. **Play** keeps time and scores each note Perfect, Great or Good, with combos. **Listen** plays the song to you. Set the speed from 40% to 125%, use a metronome, and have the app play the other hand. |
| **Sheet music** | A scrolling staff above the falling notes shows the same music in notation (switch it off in the player's options). |
| **Tricky bars** | Results show how every bar went. One tap loops the bars that went wrong, slowly, and the **speed trainer** goes 5% faster after each clean pass. You can also loop any bars yourself, or tap the progress bar to jump. |
| **Practice** | Scales (major, natural minor, harmonic minor) with fingering, five-finger patterns, chords (I–IV–V–I), arpeggios, contrary motion, rhythm drills, endless random sight-reading, note-reading quizzes and ear training. |
| **Import MP3** | Pick a recording of solo piano or keyboard. Spotify's Basic Pitch model writes down the notes on the tablet itself, then the app finds the tempo and splits the notes between your hands. You choose *melody only*, *easy* or *every note*, and can play along with the original recording. MIDI files import exactly. |
| **Progress** | XP and levels, 21 achievements (stickers in Kids mode), a daily-minutes goal, a streak and a two-week chart. Several players can share one tablet. |
| **Free play** | Play anything and the notes float up as light, with live note and chord names. |

### Tips for the microphone
- Put the tablet near the keyboard's speakers and use a piano sound.
- Calibrate once (Home → Calibrate). It matters most for electric-piano and synth sounds. The timing check at the end improves Play-mode scores.
- If notes are missed, raise **Settings → Microphone sensitivity**. If notes appear by themselves, lower it.
- Loud talking or singing right next to the tablet can be heard as notes. In lessons the app is stricter about notes it did not ask for, but a quiet room is still best.
- The green microphone light on the play screen pulses with the sound it hears and flashes on every note it recognises.

## How it's built

An Android app (Kotlin, `MainActivity.kt`) shows the web app in `app/src/main/assets/web` full-screen. The page is
served from `https://appassets.androidplatform.net/`, which counts as a secure origin and so can use the
microphone. The Android side adds the microphone permission, the file picker, MIDI (`MidiBridge.kt`), "open with"
for audio files, and the back button.

```
app/src/main/assets/web/js/
  audio/dsp.js              FFT, log-frequency spectrum, template decomposition (NMF)
  audio/tracker.js          noise removal, note on/off decisions, calibration recorders
  audio/capture-worklet.js  audio thread: microphone samples in exact 15 ms hops
  audio/detector-worker.js  Web Worker running the detector (detector-core.js)
  audio/mic.js              starts the above (or a main-thread fallback) → input events
  audio/engine.js           sampled piano, metronome, sound effects
  music/                    theory, song notation, the song library, course, exercises, MP3/MIDI transcription
  game/session.js           wait/play/listen clock, timing judgements, scoring, stars, tricky bars
  game/progress.js          profiles, XP, levels, streaks, achievements
  ui/piano.js               canvas waterfall, keyboard and sheet-music strip
  screens/                  one file per screen (Preact + htm, no build step)
```

**Tests:** `node --test tests/*.test.mjs` runs on every build. It checks that every bar of every song adds up, that
every lesson and exercise builds, and the wait/play scoring rules.

**Detector checks** (they need the piano recordings as raw audio, see `tools/build-templates.mjs`):

- `KEYGLOW_PCM=<dir> node tools/eval-detector.mjs [--calibrated]` plays clean recordings of a piano the detector was
  not built from.
- `KEYGLOW_PCM=<dir> node tools/eval-calibration.mjs` plays a whole 61-key calibration the way a person does it,
  in six rooms (quiet, echoey, fan, TV talking, electric piano, playing softly), with an occasional slip onto the
  neighbouring key. It records 365 of the 366 keys from the right strike and turns every slip away.
- `KEYGLOW_PCM=<dir> node tools/eval-realworld.mjs` plays the same music the way a tablet hears it: a small
  microphone with no bass, an echoey room, a metronome, a fan, quiet playing, an electric-piano sound, someone
  talking, and the app's own speaker playing the other hand. Across those nine conditions the detector hears
  97% of notes uncalibrated and 99% calibrated, and in lessons about 97% of what it reports is right. The weak
  spot is loud talking next to the tablet in free play, where a quarter to two fifths of reported notes are false.

## Credits and licences

- Piano samples: [Salamander Grand Piano](https://archive.org/details/SalamanderGrandPianoV3) by Alexander Holm, CC-BY 3.0
  (via the `@audio-samples/piano-mp3-velocity8` package)
- Transcription: [Basic Pitch](https://github.com/spotify/basic-pitch-ts) by Spotify, Apache 2.0, with TensorFlow.js
  (Apache 2.0) and @tonejs/midi (MIT)
- UI: [Preact](https://preactjs.com) and [htm](https://github.com/developit/htm), MIT
- Fonts: Outfit and Fredoka, SIL Open Font License
- Songs: traditional and classical melodies in the public domain, arranged for learning. Hello Middle C, Five Little
  Fingers and Robot March are original.

`tools/` holds the scripts that rebuilt the vendor bundles (`bp-entry.js`, `ui-entry.js` with esbuild) and the
piano templates (`build-templates.mjs`). `art/` holds the app icon.
