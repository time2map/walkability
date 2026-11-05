#!/usr/bin/env bash
# Local preview: config.js from .env (MAPTILER_KEY=...), then a static server on http://localhost:${PORT:-8000}
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a
echo "window.MAPTILER_KEY = '${MAPTILER_KEY}';" > config.js
exec python3 -m http.server "${PORT:-8000}" --bind 127.0.0.1
