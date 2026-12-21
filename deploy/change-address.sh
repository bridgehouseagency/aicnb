#!/usr/bin/env bash
# Switch the platform to a new web address, e.g. once admin.aiacnb.ca points to this server.
# Run from the project folder:   sudo bash deploy/change-address.sh admin.aiacnb.ca
# Records are kept; everyone just signs in again at the new address.
set -euo pipefail
cd "$(dirname "$0")/.."

NEW="${1:-}"
if ! printf '%s' "$NEW" | grep -Eq '^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$'; then
  echo "Usage: sudo bash deploy/change-address.sh admin.aiacnb.ca"
  exit 1
fi
[ -f .env ] || { echo "No .env file: run deploy/install.sh first."; exit 1; }

sed -i "s/^DOMAIN=.*/DOMAIN=${NEW}/" .env
docker compose up -d
echo "Done. Open https://${NEW} (the certificate can take a minute)."
