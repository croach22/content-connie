#!/bin/zsh
# Starts Connie on http://127.0.0.1:4800 (one process: UI, media, renders).
cd "${0:a:h}"
[ -d node_modules ] || nice -n 19 npm install --no-audit --no-fund
exec nice -n 10 npx tsx server/index.ts
