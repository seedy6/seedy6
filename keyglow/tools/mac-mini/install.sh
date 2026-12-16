#!/bin/bash
# Runs ON THE MAC MINI after sync.sh copied the app. Safe to run again.
# (Re)loads the LaunchAgent com.saeed.keyglow and checks that the server answers.
set -euo pipefail
APP="$HOME/apps/keyglow"
LABEL="com.saeed.keyglow"
PORT=4370
cd "$APP"
mkdir -p "$HOME/Library/Logs/keyglow"

P="$HOME/Library/LaunchAgents/$LABEL.plist"
cp "$LABEL.plist" "$P"
# bootout + bootstrap re-reads the plist; kickstart would keep the old one.
launchctl bootout "gui/$(id -u)" "$P" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$P"

for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "localhost:$PORT/healthz" >/dev/null 2>&1 && curl -fsS "localhost:$PORT/" | grep -q "<title>Keyglow</title>"; then
    echo "Keyglow answers on port $PORT"
    exit 0
  fi
  sleep 1
done
echo "the server did not answer; see ~/Library/Logs/keyglow/server.err.log" >&2
tail -5 "$HOME/Library/Logs/keyglow/server.err.log" >&2 || true
exit 1
