#!/usr/bin/env bash
# Restore a backup downloaded from Settings → Backups (aiacnb-backup-*.tar.gz).
# This REPLACES all current data with the backup's data.
# Run from the project folder:   sudo bash deploy/restore.sh /path/to/aiacnb-backup-....tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."

ARCHIVE="${1:-}"
if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "Usage: sudo bash deploy/restore.sh /path/to/aiacnb-backup-YYYY-MM-DD-HHMM.tar.gz"
  exit 1
fi

read -r -p "This replaces ALL current data with the backup. Type RESTORE to continue: " OK
[ "$OK" = "RESTORE" ] || { echo "Cancelled."; exit 1; }

WORK="$(mktemp -d)"
tar -xzf "$ARCHIVE" -C "$WORK"
[ -f "$WORK/aicnb.db" ] || { echo "This file does not look like a platform backup."; exit 1; }

echo "==> Stopping the app"
docker compose stop app

echo "==> Copying the backup into place"
docker compose run --rm --no-deps --user root -v "$WORK:/restore:ro" --entrypoint sh app -c '
  cp /restore/aicnb.db /data/aicnb.db &&
  rm -f /data/aicnb.db-wal /data/aicnb.db-shm &&
  mkdir -p /data/uploads && cp -a /restore/uploads/. /data/uploads/ &&
  chown -R node:node /data'

echo "==> Starting the app"
docker compose start app
rm -r "$WORK"
echo "Restore complete."
