# حديقة الحروف (Huroof Garden): an Arabic letters and reading app for children

Working title. Address: `arabic.islampoems.com`. This file is the build plan; nothing is built yet.

**How to use this plan:** say "Build Phase 1 from this plan". Each phase below ends in something a child can use,
and lists the checks that prove it works.

## 1. Decisions

Settled with you:

| Decision | Detail |
| --- | --- |
| Language | Arabic. Every word on screen and every spoken prompt is Arabic, in the grown-ups area too. The whole app runs right to left |
| Letter order | The alphabet in its normal order: ا ب ت ث … ي |
| Hosting | Cloudflare, on your account, the way `gastro.islampoems.com` is done: one Worker serves the site and its API, with `arabic.islampoems.com` set as its custom domain in the config. No DNS step by hand |
| Voices | Generated, never recorded by you. Gemini's voice model with the key Ponder already uses, and the free Arabic voices of the Edge service that NewsBrief uses as a second source |
| Listening | The app hears the child and checks what was said (section 7) |

Found in your other projects, and used below:

- All the `islampoems.com` apps live in `cortana-stage-0/apps/`. Some run on Cloudflare alone (Gastro Guide:
  Worker, storage, rate limit, secrets set by a script; Tekken Clinic: D1 database). Others run on the Mac mini.
- The Google key for voices is the Gemini key (`GEMINI_API_KEY`) that Ponder uses with
  `gemini-2.5-flash-preview-tts`. It is not in any repository, which is right; it sits in a `.env` on the Mac
  mini. The build session gets it through the secure key form, or the voice script is run on the mini.
- Publishing uses `npx wrangler` from the Mac, or the `CLOUDFLARE_API_TOKEN` repository secret in CI.

One thing left to choose: **where the code lives.** Recommended: `apps/arabic` in `cortana-stage-0`, beside
your other apps and their conventions. This plan was written in `seedy6/seedy6`, which is a public repository.

## 2. What the reference app does, and what to take from it

The app is **Dojo Sparks** by ClassDojo; "Sparky" is its animated coach. What could be confirmed from published
sources: it is for ages 3 to 7, lessons run about 15 minutes, a child can do them alone, it covers letter sounds,
pronunciation, tracing, blending, rhyming and vocabulary, it starts with common consonants and short vowels, it
models each sound before asking the child to make it, it listens through the microphone, and parents get a
progress view. It costs about $9.99 a month inside the ClassDojo app. ClassDojo does not do the listening
itself: its own transparency note says the child's audio is sent to a specialist scoring company, SpeechSuper. The game details (slide a finger while
saying the sound, feed the letter to the creature, tap cookies that each make a sound) come from your
description; no published source describes them.

An independent review (Phonics.org) praises the systematic order and the model-then-try pattern, and raises three
problems: the speech recognition may not work as advertised, it blends by chunks ("ma" + "at") where
sound-by-sound blending has better evidence, and the app pushes upgrades.

| Take | Leave |
| --- | --- |
| One coach character who models every sound, then the child tries | Chunk blending. Here blending is sound by sound, right to left |
| Short loop: hear, say, trace, play, celebrate | 15-minute lessons. Aim for 6 to 8 minutes for this age |
| Multi-sense practice: finger slides under the letters while the sound plays | A listener that can tell a child they are wrong when they are right (section 7 guards against this) |
| The app listens and answers what the child said | Upsells, adverts, outside links |
| Small steps from one sound to syllables to words | |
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
it is a clean book hand with clear vowel marks; a rounded Arabic face (Baloo Bhaijaan 2) for buttons and the
grown-ups area.

**Language:** standard Arabic, fully vowelled wherever a child reads it. The path, progress bars, sliding and
word building all run right to left. Arabic addresses a boy and a girl differently (أَحْسَنْتَ / أَحْسَنْتِ, قُلْ / قُولِي),
so each child's profile says which, and prompts use "we" forms that suit everyone wherever they can
(هَيَّا نَقُول، هَيَّا نَرْسُم), which keeps the number of clips down.

**Screens:**

1. *Who is learning?* Big avatar buttons, one per child. A small grown-ups button in the corner.
2. *Garden path.* The child's stones, the next one bouncing. A sticker book and a free-play corner.
3. *Lesson.* A fixed frame: back button behind a hold-to-exit, a progress bar of stars, the creature, the
   activity.
4. *Celebration.* Stars earned, a new sticker, the streak calendar, the creature goes to sleep until tomorrow.
5. *Grown-ups* (behind a PIN): children, reports, settings.

### A lesson (6 to 8 minutes, 7 steps)

| Step | What happens | Purpose |
| --- | --- | --- |
| 1. Warm-up | Two quick items the engine says are due | Spaced review |
| 2. Meet | The creature shows a big letter, says its name and its sound, and a picture word appears (ب، بَ، بطة) | Model first |
| 3. Say and slide | The child slides a finger under the letter, right to left; the sound plays as they slide. Then the creature cups its ear, the child says it, and the app answers what it heard | Say it aloud and be heard |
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
| **Say and slide** | Finger slides right to left under the letter or word; each part sounds as the finger passes; then the child says it and the app listens | Phase 1, listening from Phase 2 |
| **Trace** | Section 6 | Phase 1 |
| **Feed the creature** | A sound plays; two to four letters sit on dates; drag the right one to its mouth. Wrong one: a gentle head-shake and the date hops back | Phase 1 |
| **Lanterns** | Tap each lantern: it lights, shows its letter and plays its sound. Then "find بَ" | Phase 1 |
| **Dot the letter** | The same shape becomes ب ت ث, or ج ح خ, depending on the dots; the child places the dots for the sound they hear. Needed from the first week, because alphabet order brings these look-alikes together | Phase 1 |
| **Catch the star** | Letters drift past on stars; tap the one you hear. Speed adapts | Phase 4 |
| **Pairs** | Face-down cards; each flip plays its sound; match letter to letter, later letter to picture | Phase 4 |
| **First sound** | Three pictures; which one starts with م? | Phase 4 |
| **Sound train** | Carriages right to left, one sound each; slide across to blend, the whole word plays and its picture appears | Phase 5 |
| **Word builder** | Drag letters into slots right to left; when the word is complete the separate letters slide together into their joined forms | Phase 5 |

**Errorless design:** after two wrong tries on an item, the wrong choices fade and the right one glows. The child
always finishes on a success, and the engine still records that the item needed help.

## 4. Curriculum

Everything a child reads is fully vowelled. Sliding and building always run right to left. Each letter is taught
with both its name and its sound: "باء" then "بَ", "ألف" then "أَ". The sound is the consonant with a short,
crisp fatha, because a bare consonant cannot be said clearly on its own.

| World | Content | Lessons |
| --- | --- | --- |
| 1. Letters | 28 letters in their stand-alone shape: name, sound, tracing | 28 + 7 gates |
| 2. Short vowels | Fatha, kasra, damma on known letters: بَ بِ بُ | about 12 |
| 3. Shapes that join | Start, middle and end forms; the six letters that do not join forward (ا د ذ ر ز و) | about 14 |
| 4. Blending and first words | Two and three sounds; long vowels with ا و ي; picture words | about 16 |
| 5. Marks | Sukoon, shaddah, tanween; longer words | about 12 |
| 6. Reading | Short phrases and sentences. Later: familiar phrases such as the Basmala | later |

**World 1 groups** (one letter per lesson, alphabet order, a gate after each family of shapes):

| Group | Letters |
| --- | --- |
| 1 | ا ب ت ث |
| 2 | ج ح خ |
| 3 | د ذ ر ز |
| 4 | س ش ص ض |
| 5 | ط ظ ع غ |
| 6 | ف ق ك ل |
| 7 | م ن ه و ي |

Alphabet order puts look-alikes side by side, so telling them apart by their dots is taught head-on from the
second lesson. Each gate ends with a real word made only of letters met so far, where one exists (after group
1: بَابَا، بَاب), so reading starts early even though the full reading worlds come later.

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
(name), `T:ba` (trace), `S:ba-a` (syllable), `W:bab` (word), `P:ba` (say it). Per child, each item has a box
from 0 to 5. The "say it" items are tracked and reported but do not hold a child back (section 7).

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
- **Pointer Events** for all touch; **Web Audio** for effects and microphone capture; **ONNX Runtime Web** to
  run the listening model in the browser.
- **Vitest** for the engine; **Playwright** (already in this environment) for play-through tests and
  screenshots.
- **One Cloudflare Worker** serving the built site and the API, as Gastro Guide does; **D1** (SQLite) for data;
  **Workers AI** (Whisper) for hearing words; Cloudflare's rate-limit binding for wrong codes.
- Not the shared PocketBase: a child in another house should not depend on the Mac mini being up.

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
    audio/                      player.ts, sfx.ts, mic.ts
    listen/                     listener.ts (one interface), engines/, verdict.ts
    content/                    letters.ts, lessons.ts, words.ts, clips.ts, strokes/*.json
    store/                      local.ts, sync.ts                         (same interface)
    ui/                         buttons, stars, confetti, theme.css
  public/voice/                 generated clips
  worker/                       the API
  migrations/                   D1 schema
  deploy/                       wrangler.toml, publish.sh, set-codes.sh
  tools/voices/                 generate clips from clips.ts
  tools/listen/                 training, evaluation, export of the listening model
  tests/                        engine unit tests, play-through tests
.github/workflows/arabic.yml    build and test on push; deploy when CLOUDFLARE_API_TOKEN is set
```

### Content as data

Nothing about Arabic is written into the engine or the games. `letters.ts` holds each letter's id, its four
shapes, name, sound, group and picture word. `lessons.ts` lists the stones in order with their new items.
`clips.ts` lists every audio clip the app can ask for, with the text to speak; the voice generator, the review
page and the audio player all read that one list.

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

### Voices

Every clip is generated once from `clips.ts` and shipped as a file, so playing a lesson costs nothing and needs
no voice service at run time.

- **Source:** Gemini's voice model, the one Ponder uses. It takes a direction as well as the text ("warm, slow,
  clear, speaking to a small child"), which suits this. Its address is reachable from the build environment.
- **Second source:** the Edge service's Arabic voices, free and keyless, already used by NewsBrief.
- **Per letter:** the name ("باء"), the sound ("بَ"), and the picture word ("بطة"). Then syllables, words, and the
  Arabic prompts and praise, with the boy and girl forms where they differ.
- **Review page** (`/dev/voices`): every clip with a play button and a flag. You listen through once, about 15
  minutes. Names, words and prompts are ordinary speech and should be good. Single sounds are where a generated
  voice is most likely to slip; flagged clips are regenerated with the other source or another spelling.
- **Not used:** recordings lifted from websites or videos. They belong to whoever made them.
- iPad and iPhone only play sound after a first touch, so the first tap on an avatar is what unlocks audio.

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

- One **family**. The family code (three words) and the grown-up PIN are set as Worker secrets by
  `deploy/set-codes.sh`, the way Gastro Guide sets its passcode.
- A new device enters the family code once and is remembered by a long-lived, HttpOnly cookie. Share the code
  with your sister for your niece's tablet.
- Children tap their avatar. No child ever types anything.
- The grown-up PIN opens children, reports and settings for 15 minutes.
- Stored about a child: a nickname, boy or girl (for the grammar), an avatar, a colour, and their progress. No email, photo, date of birth,
  analytics or third-party scripts. The child's voice is never saved: letters and sounds are checked on the
  tablet itself, and a spoken word is sent to the listening function, transcribed and discarded.
- Wrong tries are limited to ten a minute per address.

### Data and sync

```
devices    (id, token_hash, label, last_seen)
children   (id, name, gender, avatar, color, settings_json, created_at)
items      (child_id, item_id, box, due_on, right, wrong, updated_at)       primary key (child_id, item_id)
lessons    (id, child_id, lesson_id, kind, started_at, seconds, accuracy, stars)
```

The app is local-first: progress is saved on the device straight away and a lesson never waits on the network.
At the end of each lesson the device posts that lesson and its changed items; the server keeps, per item, the
row with the later `updated_at`, and returns the merged state. A child can therefore move between a phone and a
tablet.

```
POST /api/join                     code                 → device cookie
POST /api/grownup                  pin                  → 15-minute cookie
GET  /api/children                 POST, PATCH, DELETE need the grown-up cookie
GET  /api/children/:id/state
POST /api/children/:id/sync        lesson, items[]
GET  /api/children/:id/report      grown-up
POST /api/listen                   audio, expected word → what was heard; nothing stored
```

`store/local.ts` and `store/sync.ts` share one interface, so Phase 1 ships on local storage alone and Phase 3
adds sync without touching the lesson code.

## 7. Listening to the child

The app hears what the child says and answers it.

### Why it is harder than it looks, and why it is still doable

- Dojo Sparks does not do this itself. It pays a specialist company, SpeechSuper, whose published language list
  (eight languages) does not include Arabic. Even so, an independent reviewer found the listening did not work
  as advertised.
- Microsoft's pronunciation scoring accepts Arabic, but a report from a developer says its per-sound scores
  come back empty for Arabic.
- General Arabic recognisers are trained on adults speaking sentences. On single vowelled letters, a study
  measured an off-the-shelf Arabic model at 35 to 37% correct, rising to 65% once trained on that kind of
  recording.
- What makes it doable: a public collection of Arabic letters spoken by children aged 3 to 12 now exists
  (Abjad-Kids, about 46,000 clips), and the app has an easier job than those studies. It never has to work out
  *what* was said from nothing. It knows the answer and only has to decide "was that بَ, or not?"

So there is no service to plug in for Arabic. We train a small model of our own.

### "The shape of the sound"

Comparing the child's sound to a reference recording is the right instinct, and it is built first because it is
quick. Done literally (line the two sounds up and measure the difference) it has two known weaknesses: a
child's voice is shaped differently from an adult's reference, and ب, ت and ث differ for only a few hundredths
of a second. A trained model is the same idea with the shape learned from thousands of children instead of one
recording. Both are measured side by side and the better one ships.

### Three engines behind one interface

```ts
listener.check(audio, target, lookalikes) → { verdict: 'match' | 'unsure' | 'different' | 'silence', heard? }
```

| What is said | Engine | Where it runs |
| --- | --- | --- |
| Letter names (باء) and sounds (بَ) | Our own small model, trained on children's recordings | In the browser. Nothing leaves the tablet, it works offline, it costs nothing |
| Words and phrases (بطة، قمر) | Whisper on Cloudflare Workers AI; the transcript is compared with the target after removing vowel marks and spelling variants | Cloudflare. The free daily allowance is about 200 minutes of audio |
| Also tested | Gemini, which can be sent the clip and asked what the child said. Your key already covers it. It would mean the child's audio going to Google, so it ships only if it clearly beats the others | Google |
| Comparison only | The reference-matching baseline, and any paid scoring service that confirms Arabic | Used in testing to judge the others |

**The model.** Training data: Abjad-Kids for letter names; the Horouf collection of vowelled letters (available
from its authors on request) for sounds; our own generated voices; all stretched toward children's pitch and
mixed with room noise. Two sizes are tried: a tiny network that trains on an ordinary processor, and a larger
one built on a pretrained speech model that needs a few hours on the Mac mini or a free GPU notebook. The result is exported to run in the browser and loads in the background after the first screen.
Budget: 15 MB or less.

**Before training:** check each dataset's licence and that the vowelled-sound data can be obtained. If it
cannot, sounds are trained from generated and pitch-shifted voices alone, which will be weaker than names.

### How the app answers

| Verdict | What the child sees |
| --- | --- |
| Match | The creature cheers, a star |
| Unsure | The creature says it again and cups its ear for one more try, then moves on with praise |
| Different, and sure of it | "I heard تَ. Listen: بَ." One more try, then move on |
| Silence | A gentle prompt. If the microphone is refused, speaking steps are skipped |

The settings lean toward accepting. A missed mistake costs little; telling a four-year-old she is wrong when she
is right costs a lot. For the same reason "say it" results are reported to you but do not hold up the path
until the numbers below are met, and the throat and emphatic letters are always judged gently.

### Proving it

- A test set of children the model has never heard, split by speaker.
- **Targets:** at least 90% of correct attempts accepted, and at least 70% of wrong-letter attempts caught among
  look-alikes and sound-alikes.
- A ten-minute try with your daughter on the tablet, with a grown-up screen showing what the app heard.
- The results go in `tools/listen/REPORT.md`, per letter. Where a letter misses the target it stays in gentle
  mode (it never says "different"), and the report says so.

This is the one part of the plan whose outcome is not known in advance. Letter names and words are likely to
work well. Single sounds are the open question, and alphabet order means the hardest pairs to tell apart by
ear (ب ت ث, then ج ح خ) come in the first two weeks. The plan measures them before relying on them.

## 8. Phases

**Phase 1: a real lesson on a tablet.** Static site, no server.
- Scaffold, theme, creature, sound effects.
- Generated voices for groups 1 and 2 and the Arabic prompts, with the review page.
- "Who is learning?" with profiles on the device; garden path; lesson runner; celebration.
- Activities: Meet, Say and slide (the child says it and the creature cheers; no checking yet), Trace, Feed the
  creature, Lanterns, Dot the letter.
- Groups 1 and 2 (ا ب ت ث ج ح خ) with stroke paths, lessons and gates.
- Arabic and right to left throughout.
- Progress engine with boxes, daily lesson, practice days, streak calendar.
- *Done when:* engine unit tests pass; a Playwright run plays a whole lesson by touch at phone and tablet
  sizes with no console errors; the stroke contact sheet and the voices have been checked; a second day offers
  the next stone and a failed day offers a practice day.
- *Needs from you:* the Gemini key through the secure form (or run the voice script on the mini); a listen
  through the review page; the picture words checked.

**Phase 2: listening.**
- Microphone capture, the listener interface and the verdict rules.
- Data and licences checked; evaluation harness; the reference-matching baseline; both model sizes trained and
  measured; the best one exported to the browser.
- The Worker with the site and `/api/listen` for words; `arabic.islampoems.com` live.
- Grown-up "what did it hear" screen.
- *Done when:* `tools/listen/REPORT.md` shows per-letter results against the targets; the lesson answers a
  spoken letter on an iPad and an Android tablet; turning the microphone off skips speaking steps cleanly.
- *Needs from you:* one `deploy/publish.sh` run from the Mac (or the Cloudflare token as a repository secret),
  and time on the Mac mini for training.

**Phase 3: family, devices, grown-ups.**
- D1 schema, API, family code and PIN (`deploy/set-codes.sh`), sync.
- Grown-ups area: add and edit children, report, settings (lessons per day, tracing ease, listening on
  or off).
- *Done when:* a lesson finished on one device appears on another; the report matches what was played; API
  tests cover wrong code, wrong PIN and rate limits.

**Phase 4: the whole alphabet.**
- Groups 3 to 7 with stroke paths and voices. Catch the star, Pairs, First sound. Sticker book.
  Skip-ahead check. Free-play corner. Listening model extended and re-measured for all 28 letters.

**Phase 5: reading.**
- Worlds 2 and 4: short vowels, Sound train, Word builder with the joining animation, picture words, spoken
  words checked.

**Phase 6: joining and marks.**
- Worlds 3 and 5. Tracing of joined forms.

## 9. Risks

| Risk | Handling |
| --- | --- |
| The listener cannot tell single sounds apart well enough | Measured per letter before it is relied on; weak letters stay in gentle mode; names and words carry the speaking practice meanwhile |
| A dataset's licence does not allow this use, or the vowelled-sound data is not released | Checked first in Phase 2; fall back to generated and pitch-shifted voices for training |
| A generated voice mispronounces a sound | Your review page; regenerate or swap the clip |
| The model is too heavy for an old tablet | 15 MB budget, loaded in the background; the tiny model is the fallback |
| Hand-authored stroke paths look wrong | Contact sheet over the real glyph, your review of each group before it ships |
| Tracing too strict or too loose for small fingers | Tolerance is a setting; tune it by watching her do the first lessons |
| A child races through by tapping everything | "Helped" answers do not raise the box, so the engine still schedules the review |
| Picture words or prompt wording not what you would say | Single data files, reviewed by you in Phase 1 |

## Sources

- Dojo Sparks: https://www.classdojo.com/sparks/ and
  https://help.classdojo.com/hc/en-us/articles/36245670598541-Dojo-Sparks-FAQ-for-Parents
- Independent review: https://www.phonics.org/dojo-sparks-app-review/
- Review by a ClassDojo employee (disclosed): https://newliteracies.ai/guides/dojo-sparks/
- Teach Your Monster to Read overview: https://www.teachyourmonster.org/?p=917
- Arabic alphabet apps (store listings): https://apps.apple.com/fi/app/abjad/id570214181,
  https://apps.apple.com/app/id1441941213, https://apps.apple.com/us/app/arabic-for-kids-alphabet/id6467179976
- Who does Dojo Sparks' listening: https://help.classdojo.com/hc/en-us/articles/34969247491341-Parent-AI-Transparency-Note
- SpeechSuper pricing and languages: https://www.speechsuper.com/pricing.html
- Microsoft scoring and Arabic: https://learn.microsoft.com/en-au/answers/questions/2283242/azure-speech-pronunciation-assessment-empty-phonem
- Single vowelled letters, 35 to 37% then 65% (Horouf): https://arxiv.org/abs/2508.19587
- Abjad-Kids children's recordings: https://arxiv.org/pdf/2603.20255 and https://huggingface.co/datasets/Aziz-snoubra/Abjad-Kids
- Whisper on Cloudflare: https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo and
  https://developers.cloudflare.com/workers-ai/platform/pricing/
- Your own projects, read for hosting and voices: `cortana-stage-0` (Gastro Guide, Tekken Clinic, Ponder,
  NewsBrief) and `lingo`
- Noorani Qaida order: https://www.quransheikh.com/noorani-qaida-rules-in-english/

These pages could only be read through search summaries from this environment, not opened directly.
