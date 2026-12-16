#!/bin/bash
# Deploy from the MacBook: test, copy the web app and the server to
# ~/apps/keyglow on the Mac mini, then run install.sh there.
#
#   tools/mac-mini/sync.sh
#
# The mini gets the files of this checkout as they are now, committed or not.
set -euo pipefail
MINI="${KEYGLOW_HOST:-saeed@100.84.1.18}"
HERE="$(cd "$(dirname "$0")" && pwd)"
KEYGLOW="$(cd "$HERE/../.." && pwd)"
cd "$KEYGLOW"
node --test tests/*.test.mjs >/dev/null 2>&1 || { echo "tests failed: run node --test tests/*.test.mjs" >&2; exit 1; }

ssh "$MINI" 'mkdir -p ~/apps/keyglow/web'
rsync -a --delete --exclude .DS_Store "$KEYGLOW/app/src/main/assets/web/" "${MINI}:apps/keyglow/web/"
rsync -a --exclude .DS_Store --exclude sync.sh "$HERE/" "${MINI}:apps/keyglow/"
ssh "$MINI" 'bash ~/apps/keyglow/install.sh'
