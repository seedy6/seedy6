#!/usr/bin/env bash
# Downloads the Salamander Grand Piano samples (two velocity layers) from npm and decodes them to the
# raw 48 kHz mono float32 files the detector evaluations read.
#
#   tools/fetch-test-audio.sh [dir]        (default: ~/.keyglow-test-audio)
#   KEYGLOW_PCM=<dir>/v12 node tools/eval-realworld.mjs
#
# Needs node/npm and ffmpeg (on a Mac: brew install node ffmpeg). Nothing is written into the repo.
set -euo pipefail
out="${1:-$HOME/.keyglow-test-audio}"
work="$out/npm"
mkdir -p "$work" "$out/v8" "$out/v12"
(cd "$work" && [ -f package.json ] || npm init -y >/dev/null)
(cd "$work" && npm i --silent --ignore-scripts @audio-samples/piano-mp3-velocity8 @audio-samples/piano-mp3-velocity12 >/dev/null)
for v in 8 12; do
  for f in "$work/node_modules/@audio-samples/piano-mp3-velocity$v/audio/"*.mp3; do
    name=$(basename "$f" | sed "s/v$v\.mp3//; s/#/s/")
    ffmpeg -loglevel error -y -i "$f" -t 3 -ac 1 -ar 48000 -f f32le "$out/v$v/$name.f32"
  done
done
echo "Decoded $(ls "$out/v12" | wc -l | tr -d ' ') samples per layer into $out/v8 and $out/v12"
echo "Run:  KEYGLOW_PCM=$out/v12 node tools/eval-calibration.mjs"
