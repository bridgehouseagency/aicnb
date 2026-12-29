#!/usr/bin/env bash
# Install the latest version of the platform. Data is kept.
# Run from the project folder:   sudo bash deploy/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Saving a backup first"
docker compose exec -T app node --no-warnings -e "require('./server/backup').dailySnapshot()" || echo "(backup skipped: app not running)"

echo "==> Getting the latest code"
git pull --ff-only

echo "==> Rebuilding and restarting"
docker compose up -d --build
# Apply any web-server (Caddy) setting changes, such as the upload size limit.
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile || docker compose restart caddy
docker image prune -f >/dev/null

echo "Done."
