#!/usr/bin/env bash
# The desktop app with hot reload (`make dev`). With an argument, also runs the share server on this machine and points
# the app at it:
#   local    storage on this machine (no Cloudflare account needed)
#   preview  the storage of the pull request previews (needs `npx wrangler login`); shared, so what you delete is gone
# Either one also turns SkitchCraft Cloud on in the app (SKITCHCRAFT_CLOUD=1; off by default, docs/development.md).
set -eu

MODE="${1:-}"
PORT="${CLOUD_PORT:-8787}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
app() { cd "$ROOT/app" && npm run tauri dev; }

case "$MODE" in
  "") app; exit ;;
  local) config=wrangler.jsonc ;;
  preview) config=wrangler.preview-data.jsonc ;;
  *) echo "CLOUD must be local or preview, not '$MODE'." >&2; exit 1 ;;
esac

URL="http://localhost:$PORT"
if curl -s -o /dev/null "$URL"; then
  echo "Port $PORT is already in use. Free it, or choose another with CLOUD_PORT=…" >&2
  exit 1
fi

cd "$ROOT/site"
if [ ! -f .dev.vars ]; then
  printf 'ADMIN_PASSWORD=dev\nSHARE_SALT=dev-only\n' > .dev.vars
  echo "Created site/.dev.vars (admin password: dev)."
elif ! grep -q '^SHARE_SALT=' .dev.vars; then
  echo "site/.dev.vars has no SHARE_SALT: add one (any text), or the share server answers 503." >&2
  exit 1
fi
[ "$MODE" = local ] && npx wrangler d1 migrations apply skitchcraft-share --local </dev/null

node_modules/.bin/wrangler dev -c "$config" --port "$PORT" </dev/null &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM

for _ in $(seq 1 120); do
  curl -s -o /dev/null "$URL" && break
  kill -0 "$server" 2>/dev/null || { echo "The share server did not start." >&2; exit 1; }
  sleep 0.5
done
curl -s -o /dev/null "$URL" || { echo "The share server did not answer." >&2; exit 1; }

echo "Share server: $URL (admin: $URL/admin/#cloud), storage: $MODE"
(SKITCHCRAFT_CLOUD=1 SKITCHCRAFT_CLOUD_URL="$URL" app)
