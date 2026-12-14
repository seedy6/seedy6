# Huroof Garden: an Arabic letters and reading app for children

Working title. Target address: `arabic.islampoems.com`. This file is the build plan; nothing is built yet.

**How to use this plan:** open a session on this repo and say "Build Phase 1 from `arabic/PLAN.md`". Each
phase below ends in something a child can use, and lists the checks that prove it works.

## 1. Decisions to confirm

These are assumed below. Changing any of them changes the plan, so confirm or correct them before building.

| # | Assumed | Why | If it is wrong |
| --- | --- | --- | --- |
| 1 | The app teaches **Arabic** letters and reading | The address you chose is `arabic.…` | The engine, games and accounts are language-neutral; only `src/content/` and the right-to-left handling change |
| 2 | Hosting is **Cloudflare Pages + D1** (free tier), with `arabic.islampoems.com` pointed at it by one CNAME record | Could not see how `islampoems.com` is hosted from here. Cloudflare gives static hosting, a small API and a database in one place, and a subdomain can point at it without moving the main site | Phase 1 is a plain static site and runs anywhere. Only Phase 2 (accounts and sync) depends on the host |
| 3 | **You record the voice** in a built-in recording page; the browser's Arabic text-to-speech is only a stand-in until then | Correct, warm pronunciation is the whole point, and computer voices are unreliable on single letter sounds | With a Google Cloud key, a full placeholder voice set can be generated at build time instead |
| 4 | Letters come in **sound-first groups of four** (section 4), not alif-ba-ta order | Lets a child read real words (ماما، بابا) in week one, and keeps the hard throat and emphatic letters for later | The order is one data file; a classic alif-ba-ta track can be offered as a second path |
| 5 | Spoken instructions are in **English**, content in fully vowelled standard Arabic | Matches a child growing up with English around them | A per-child setting switches the instructions to Arabic |

## 2. What the reference app does, and what to take from it

The app is **Dojo Sparks** by ClassDojo; "Sparky" is its animated coach. What could be confirmed from published
sources: it is for ages 3 to 7, lessons run about 15 minutes, a child can do them alone, it covers letter sounds,
pronunciation, tracing, blending, rhyming and vocabulary, it starts with common consonants and short vowels, it
models each sound before asking the child to make it, it listens through the microphone, and parents get a
progress view. It costs about $9.99 a month inside the ClassDojo app. The game details (slide a finger while
saying the sound, feed the letter to the creature, tap cookies that each make a sound) come from your
description; no published source describes them.

An independent review (Phonics.org) praises the systematic order and the model-then-try pattern, and raises three
problems: the speech recognition may not work as advertised, it blends by chunks ("ma" + "at") where
sound-by-sound blending has better evidence, and the app pushes upgrades.

| Take | Leave |
| --- | --- |
| One coach character who models every sound, then the child tries | Chunk blending. Here blending is sound by sound, right to left |
| Short loop: hear, say, trace, play, celebrate | 15-minute lessons. Aim for 6 to 8 minutes for this age |
| Multi-sense practice: finger slides under the letters while the sound plays | Trusting speech recognition to mark a child right or wrong (section 7) |
| Small steps from one sound to syllables to words | Upsells, adverts, outside links |
| Tracing where the finger may lift between strokes | |
| Parent view of what was done and what is hard | |

From Arabic alphabet apps on the stores (Abjad, Arabic Letters with Tashkeel, Alif Play and others; store
listings only, not independent reviews): most stop at naming and tracing the 28 letters. Few carry on to short
vowels, joining and reading words. That continuation is where this app is worth building.

**Originality rule for the build:** copy no names, characters, art, sounds or screens from Dojo Sparks or any
other app. The mechanics above are common to the genre; the creature, world, artwork and audio here are our own.

## 3. The experience

**Who it is for:** children of about 3 to 7 who cannot read yet. So: no instructions in text, every prompt is
spoken, touch targets are at least 72 px, and nothing can be "failed".

**World:** a garden at golden hour, reached along a winding path of stepping stones. Each stone is one lesson;
each stretch of the path is a group of letters ending in a gate. The creature who lives there is hungry for
letters. On first run the child picks its colour and names it, so it is theirs.

**Look:** soft, chunky, rounded shapes; cream background `#FFF7E8`, teal `#1FB5A6`, coral `#FF7A59`, sun yellow
`#FFC93C`, plum `#4A3478` for text. Squash-and-stretch on everything that is touched, confetti on success, and
calmer motion when the device asks for reduced motion. All art is SVG and CSS made in code, and sound effects are
synthesised with Web Audio, as in the other projects in this repo.

**Fonts** (open licence, bundled, no outside requests): Noto Naskh Arabic for the letters being taught, because
it is a clean book hand with clear vowel marks; Fredoka for the few Latin words grown-ups see.

**Screens:**

1. *Who is learning?* Big avatar buttons, one per child. A small grown-ups button in the corner.
2. *Garden path.* The child's stones, the next one bouncing. A sticker book and a free-play corner.
3. *Lesson.* A fixed frame: back button behind a hold-to-exit, a progress bar of stars, the creature, the
   activity.
4. *Celebration.* Stars earned, a new sticker, the streak calendar, the creature goes to sleep until tomorrow.
5. *Grown-ups* (behind a PIN): children, reports, recording studio, settings.

### A lesson (6 to 8 minutes, 7 steps)

| Step | What happens | Purpose |
| --- | --- | --- |
| 1. Warm-up | Two quick items the engine says are due | Spaced review |
| 2. Meet | The creature shows a big letter, says its name and its sound, and a picture word appears (ب، بَ، بطة) | Model first |
| 3. Say and slide | The child slides a finger under the letter, right to left; the sound plays as they slide. Then the microphone records them and plays it back next to the model | Say it aloud, hear yourself |
| 4. Trace | A firefly draws the letter, then the child traces it, then traces with less help | Writing and shape memory |
| 5. Game | Feed the creature (always first for a new letter) | Hear a sound, find its letter |
| 6. Game | One other game from the list below, chosen by the engine | Same skill, new setting |
| 7. Celebrate | Stars, sticker, streak | Reason to come back |

From the second world on, step 6 becomes a blending or word-building game.

### Activities

Each is one component with the same contract (section 6), so games can be added without touching the engine.

| Activity | How it plays | From |
| --- | --- | --- |
| **Meet** | Model the name, sound and picture word; tap to hear again | Phase 1 |
| **Say and slide** | Finger slides right to left under the letter or word; each part sounds as the finger passes; record and play back | Phase 1 |
| **Trace** | Section 6 | Phase 1 |
| **Feed the creature** | A sound plays; two to four letters sit on dates; drag the right one to its mouth. Wrong one: a gentle head-shake and the date hops back | Phase 1 |
| **Lanterns** | Tap each lantern: it lights, shows its letter and plays its sound. Then "find بَ" | Phase 1 |
| **Dot the letter** | The same boat shape becomes ب ت ث ن ي depending on the dots; the child places the dots for the sound they hear. Particular to Arabic and aimed at its most common confusion | Phase 3 |
| **Catch the star** | Letters drift past on stars; tap the one you hear. Speed adapts | Phase 3 |
| **Pairs** | Face-down cards; each flip plays its sound; match letter to letter, later letter to picture | Phase 3 |
| **First sound** | Three pictures; which one starts with م? | Phase 3 |
| **Sound train** | Carriages right to left, one sound each; slide across to blend, the whole word plays and its picture appears | Phase 4 |
| **Word builder** | Drag letters into slots right to left; when the word is complete the separate letters slide together into their joined forms | Phase 4 |

**Errorless design:** after two wrong tries on an item, the wrong choices fade and the right one glows. The child
always finishes on a success, and the engine still records that the item needed help.

## 4. Curriculum

Everything a child reads is fully vowelled. Sliding and building always run right to left. Each letter is taught
with both its name and its sound.

| World | Content | Lessons |
| --- | --- | --- |
| 1. Letters | 28 letters in their stand-alone shape: name, sound, tracing | 28 + 7 gates |
| 2. Short vowels | Fatha, kasra, damma on known letters: بَ بِ بُ | about 12 |
| 3. Shapes that join | Start, middle and end forms; the six letters that do not join forward (ا د ذ ر ز و) | about 14 |
| 4. Blending and first words | Two and three sounds; long vowels with ا و ي; picture words | about 16 |
| 5. Marks | Sukoon, shaddah, tanween; longer words | about 12 |
| 6. Reading | Short phrases and sentences. Later: familiar phrases such as the Basmala | later |

**World 1 groups** (one letter per lesson, a gate after every four):

| Group | Letters | Note |
| --- | --- | --- |
| 1 | ا ب م ل | Easy sounds, unlike shapes; gives ماما and بابا |
| 2 | ت ن د ر | First dot contrasts with ب |
| 3 | س ك ف و | |
| 4 | ي ه ج ز | |
| 5 | ث ذ ش ح | Shapes already known, new dots |
| 6 | خ ع غ ق | Throat letters |
| 7 | ص ض ط ظ | Emphatic letters |

Saying the throat and emphatic letters well takes years. The app teaches a child to recognise them and never
holds progress back on producing them.

**Picture words** (please review; one file to edit):

| | | | | | | |
| --- | --- | --- | --- | --- | --- | --- |
| ا أسد | ب بطة | ت تفاحة | ث ثعلب | ج جمل | ح حصان | خ خروف |
| د دب | ذ ذرة | ر ريشة | ز زرافة | س سمكة | ش شمس | ص صاروخ |
| ض ضفدع | ط طائرة | ظ ظرف | ع عنب | غ غيمة | ف فيل | ق قمر |
| ك كتاب | ل ليمون | م موز | ن نجمة | ه هدية | و وردة | ي يد |

Pictures come from one open-licensed emoji set bundled as SVG (Noto Emoji or Twemoji; confirm the licence and
add the attribution when adding it), so they look the same on every device.

## 5. Progress: a lesson a day that adapts

**What is tracked.** Each thing a child can know is an item: `L:ba` (hear the sound, find the letter), `N:ba`
(name), `T:ba` (trace), `S:ba-a` (syllable), `W:bab` (word). Per child, each item has a box from 0 to 5.

- Right on the first try: up one box. Needed help or was wrong: down one box, and it comes back later in the
  same lesson.
- An item is due again after 0, 1, 2, 4, 7 or 14 days, by box. Box 3 or higher counts as known.

**Building today's lesson.** New items from the next stone, plus up to four due items, with priority to "tricky"
ones (wrong twice or more in the last three sessions).

**What happens next,** from first-try accuracy on the new items:

| Accuracy | Next day |
| --- | --- |
| 80% or more | The next stone |
| 50 to 79% | The next stone, with extra review of today's items |
| Under 50% | A practice day: today's items again in different games. It looks like any other lesson to the child |

**Gates.** After each group, a mixed review of its four letters. Passing opens the next stretch of path. Not
passing gives two practice days, then the gate again.

**Skipping ahead.** A grown-up can run a quick check for an older child; every group they already know is marked
done and they start where they stop being sure.

**Inside games.** The number of choices grows from 2 to 4, and the wrong choices move from unlike letters to
look-alikes (ب ت ث) as the box rises.

**Daily rhythm.** One new lesson a day by default (a grown-up can set 1 to 3). After that the creature sleeps;
free play of games already met stays open. The streak is a sticker calendar. A missed day leaves a gap and
nothing is taken away.

**The grown-up report**, per child: days and minutes this week, the path so far, each letter coloured by box,
the tricky list, and the last ten lessons with accuracy.

## 6. Technical design

### Stack

- **Vite + TypeScript + Preact.** Small, fast on old tablets, and typed content files catch mistakes.
- **PWA:** installable to the home screen, works offline once loaded.
- **Pointer Events** for all touch; **Web Audio** for effects; **MediaRecorder** for recordings.
- **Vitest** for the engine; **Playwright** (already in this environment) for play-through tests and
  screenshots.
- **Cloudflare Pages** for the site, **Pages Functions** for the API, **D1** (SQLite) for data.

### Layout in this repo

```
arabic/
  PLAN.md
  index.html, vite.config.ts, package.json
  src/
    app.tsx, routes/            who-is-learning, garden, lesson, celebrate, grownups
    engine/                     progress.ts, composer.ts, difficulty.ts   (pure, no DOM, fully tested)
    activities/                 meet, slide, trace, feed, lanterns, …     (one folder each)
    creature/                   the SVG character and its moods
    audio/                      player.ts (provider chain), sfx.ts, recorder.ts
    content/                    letters.ts, lessons.ts, words.ts, clips.ts, strokes/*.json
    store/                      local.ts, sync.ts                         (same interface)
    ui/                         buttons, stars, confetti, theme.css
  functions/api/                Pages Functions
  migrations/                   D1 schema
  tests/                        engine unit tests, play-through tests
.github/workflows/arabic.yml    build, test, deploy on push to arabic/**
```

### Content as data

Nothing about Arabic is written into the engine or the games. `letters.ts` holds each letter's id, its four
shapes, name, sound, group and picture word. `lessons.ts` lists the stones in order with their new items.
`clips.ts` lists every audio clip the app can ask for, with the text to speak; it drives the audio player, the
recording studio and the stand-in voice from one list.

### Activity contract

```ts
type ActivityProps = {
  items: Item[];            // what to practise, chosen by the composer
  difficulty: Difficulty;   // choices, look-alike level, speed, tracing help
  audio: AudioPlayer;
  onAttempt: (itemId: string, result: 'first-try' | 'helped' | 'wrong') => void;
  onDone: () => void;
};
```

The lesson runner owns the order, the progress bar and the exit; an activity only plays its round and reports.

### Audio

A clip is looked up in order: **your recording** (from the studio), then a **bundled clip** if one ships, then
the **browser's Arabic voice**. The stand-in has not been tested on single vowelled letters and should be
expected to be poor on some; it exists so the app is usable on day one. iPad and iPhone only play sound after a
first touch, so the "Who is learning?" tap is what unlocks audio.

**Recording studio** (grown-ups area): the clip list grouped by lesson, each with the text to say, a record
button, playback, and redo. Silence is trimmed and loudness evened out in the browser. About 200 short clips
cover Worlds 1 and 2: letter names, letter sounds, vowelled syllables, picture words and a few dozen prompts and
praises. The studio shows which lessons are fully voiced.

### Tracing

There is no ready-made stroke data for Arabic that could be confirmed, so the paths are authored here.

- Each letter is a list of strokes in writing order in a 1000 × 1000 box: `{ kind: 'path', d }` for a pen
  stroke drawn in the direction it is written, `{ kind: 'dot', x, y }` for a dot.
- **The big letter on screen is drawn from these same paths** as a fat round-ended line, so the guide and the
  shape can never disagree. The real font glyph sits small beside it as "how it looks in a book".
- Each path is sampled into points about 12 units apart. The finger must start within 110 units of the next
  unvisited point and then advance through the points in order, within 90 units, with a look-ahead of 6 points
  to forgive wobble. Lifting the finger keeps the progress. Straying shows a gentle hint back to the last good
  point and never resets the stroke. Dots are taps.
- Three passes with fading help: firefly shows the way; full guide with arrows; start dot only. Tolerance has
  an "easier" setting for the youngest.
- A dev-only contact sheet (`/dev/strokes`) lays every letter's paths over the font glyph for checking by eye,
  and the play-through test traces each one with synthetic pointer moves.

### Accounts without passwords for children

- One **family**. On a fresh deployment the first visitor who knows the `SETUP_SECRET` (a deployment variable)
  sets a **family code** (three words) and a **grown-up PIN**.
- A new device enters the family code once and is remembered by a long-lived, HttpOnly cookie. Share the code
  with your sister for your niece's tablet.
- Children tap their avatar. No child ever types anything.
- The grown-up PIN opens children, reports, studio and settings for 15 minutes.
- Stored about a child: a nickname, an avatar, a colour, and their progress. No email, photo, date of birth,
  analytics or third-party scripts. A child's own voice recordings stay on the device and are deleted when the
  lesson ends; only the grown-up's studio clips are uploaded.
- Code and PIN are stored hashed; wrong tries are rate-limited.

### Data and sync

```
families   (id, code_hash, pin_hash, created_at)
devices    (id, family_id, token_hash, label, last_seen)
children   (id, family_id, name, avatar, color, settings_json, created_at)
items      (child_id, item_id, box, due_on, right, wrong, updated_at)       primary key (child_id, item_id)
lessons    (id, child_id, lesson_id, kind, started_at, seconds, accuracy, stars)
clips      (key, family_id, mime, bytes, updated_at)                        studio recordings, about 30 KB each
```

The app is local-first: progress is saved on the device straight away and a lesson never waits on the network.
At the end of each lesson the device posts that lesson and its changed items; the server keeps, per item, the
row with the later `updated_at`, and returns the merged state. A child can therefore move between a phone and a
tablet.

```
POST /api/setup                    secret, code, pin
POST /api/join                     code                 → device cookie
POST /api/grownup                  pin                  → 15-minute cookie
GET  /api/children                 POST, PATCH, DELETE need the grown-up cookie
GET  /api/children/:id/state
POST /api/children/:id/sync        lesson, items[]
GET  /api/children/:id/report      grown-up
GET  /api/clips                    list
GET  /api/clips/:key               PUT, DELETE need the grown-up cookie
```

`store/local.ts` and `store/sync.ts` share one interface, so Phase 1 ships on local storage alone and Phase 2
adds sync without touching the lesson code.

## 7. Listening to the child

The plan does **not** mark a child right or wrong by speech recognition. In-browser recognition is only
partially supported on iPad and Android, Arabic support differs by browser, and nothing found suggests it copes
with a four-year-old saying one letter sound. Even the reference app's recognition is questioned by reviewers.
A wrong "try again" on a sound the child said correctly does more harm than no check.

Instead, "Say and slide" records the child and plays them back beside the model, which is what a teacher does:
listen, then compare. A grown-up sitting alongside can tap a thumbs-up, which the report shows.

Later, as an experiment behind a setting: whole-word recognition (not single sounds) on devices that support
it, used only to add praise, never to block.

## 8. Phases

**Phase 1: a real lesson on a tablet.** Static site, no server.
- Scaffold, theme, creature, audio player with the stand-in voice, sound effects.
- "Who is learning?" with profiles on the device; garden path; lesson runner; celebration.
- Activities: Meet, Say and slide, Trace, Feed the creature, Lanterns.
- Groups 1 and 2 (eight letters) with stroke paths, lessons and gates.
- Progress engine with boxes, daily lesson, practice days, streak calendar.
- *Done when:* engine unit tests pass; a Playwright run plays a whole lesson by touch at phone and tablet
  sizes with no console errors; the stroke contact sheet has been checked by eye; a second day offers the next
  stone and a failed day offers a practice day.

**Phase 2: family, devices, grown-ups.**
- Cloudflare project, D1 schema, API, family code, PIN, sync.
- Grown-ups area: add and edit children, report, settings (lessons per day, instruction language, tracing
  ease).
- Recording studio; recorded clips replace the stand-in voice.
- Deploy workflow; `arabic.islampoems.com` live.
- *Done when:* a lesson finished on one device appears on another; the report matches what was played; a clip
  recorded in the studio is what the lesson plays; API tests cover wrong code, wrong PIN and rate limits.
- *Needs from you:* a Cloudflare account, an API token saved as a repository secret, and one CNAME record.

**Phase 3: the whole alphabet.**
- Groups 3 to 7 with stroke paths. Dot the letter, Catch the star, Pairs, First sound. Sticker book. Skip-ahead
  check. Free-play corner.

**Phase 4: reading.**
- Worlds 2 and 4: short vowels, Sound train, Word builder with the joining animation, picture words.

**Phase 5: joining and marks.**
- Worlds 3 and 5. Tracing of joined forms. Optional whole-word listening experiment.

## 9. Risks

| Risk | Handling |
| --- | --- |
| Stand-in voice mispronounces letters | Record the first eight letters before your daughter's first lesson; the studio makes that about ten minutes |
| Hand-authored stroke paths look wrong | Contact sheet over the real glyph, your review of each group before it ships |
| Tracing too strict or too loose for small fingers | Tolerance is a setting; tune it by watching her do the first lessons |
| A child races through by tapping everything | "Helped" answers do not raise the box, so the engine still schedules the review |
| Word list or letter order not what you would teach | Both are single data files, reviewed by you in Phase 1 |

## Sources

- Dojo Sparks: https://www.classdojo.com/sparks/ and
  https://help.classdojo.com/hc/en-us/articles/36245670598541-Dojo-Sparks-FAQ-for-Parents
- Independent review: https://www.phonics.org/dojo-sparks-app-review/
- Review by a ClassDojo employee (disclosed): https://newliteracies.ai/guides/dojo-sparks/
- Teach Your Monster to Read overview: https://www.teachyourmonster.org/?p=917
- Arabic alphabet apps (store listings): https://apps.apple.com/fi/app/abjad/id570214181,
  https://apps.apple.com/app/id1441941213, https://apps.apple.com/us/app/arabic-for-kids-alphabet/id6467179976
- Speech recognition support: https://caniuse.com/speech-recognition
- Noorani Qaida order: https://www.quransheikh.com/noorani-qaida-rules-in-english/

These pages could only be read through search summaries from this environment, not opened directly.
