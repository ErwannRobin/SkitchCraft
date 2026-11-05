#!/usr/bin/env bash
# Frees the dev-server port (default 1420) when a stale Vite from *this* checkout still holds it,
# e.g. left behind after a crashed `tauri dev`. Anything else on the port is left alone and reported.
set -u

PORT="${1:-1420}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

command -v lsof >/dev/null 2>&1 || exit 0 # no lsof (e.g. Windows): let Vite report the conflict itself

pids="$(lsof -nP -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true)"
[ -z "$pids" ] && exit 0

for pid in $pids; do
  cmd="$(ps -o command= -p "$pid" 2>/dev/null || true)"
  case "$cmd" in
    *"$ROOT/app/node_modules/"*vite*)
      echo "Port $PORT held by stale Vite (pid $pid) from this checkout; stopping it."
      kill "$pid" 2>/dev/null || true
      for _ in 1 2 3 4 5 6 7 8 9 10; do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.2
      done
      ;;
    *)
      echo "Port $PORT is in use by another process (pid $pid): $cmd" >&2
      echo "Stop it or free the port, then re-run." >&2
      exit 1
      ;;
  esac
done
