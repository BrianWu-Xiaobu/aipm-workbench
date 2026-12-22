#!/bin/zsh
cd "$(dirname "$0")"
if curl -fsS http://127.0.0.1:4317/ >/dev/null 2>&1; then open http://127.0.0.1:4317/; exit; fi
(sleep 2; open http://127.0.0.1:4317/) &
exec ./runtime/node_modules/.bin/node server.mjs
