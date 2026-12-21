#!/usr/bin/env bash
# Sample data for presentations.
#   sudo bash deploy/demo.sh load    fills an EMPTY platform with sample funders, projects, tasks...
#   sudo bash deploy/demo.sh erase   deletes ALL records and receipts, to start real use
set -euo pipefail
cd "$(dirname "$0")/.."

wait_ready() {
  for _ in $(seq 1 60); do
    if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  echo "The platform did not start. See: docker compose logs --tail 100 app"
  exit 1
}

case "${1:-}" in
  load)
    wait_ready
    docker compose exec -T app node --no-warnings server/seed-demo.js
    echo
    echo "Sample data loaded. Sample sign-ins (password Demo2026):"
    echo "  ceo@aiacnb.ca  admin@aiacnb.ca  finance@aiacnb.ca  pm@aiacnb.ca"
    echo "  intern@aiacnb.ca  intern2@aiacnb.ca  board@aiacnb.ca"
    echo "If the CEO email you chose at install is ceo@aiacnb.ca, that account keeps the install password."
    echo "Do not enter real information until you run: sudo bash deploy/demo.sh erase"
    ;;
  erase)
    echo "This deletes ALL records, receipts and server backups on this platform."
    echo "Only the CEO account from the .env file is created again, with its install password."
    read -r -p "Type ERASE to confirm: " answer
    [ "$answer" = "ERASE" ] || { echo "Cancelled."; exit 1; }
    docker compose stop app
    docker compose rm -f app
    docker volume rm aiacnb_aiacnb-data
    docker compose up -d
    wait_ready
    echo "Done. The platform is empty and ready for real use."
    echo "CEO sign-in: $(grep '^AICNB_CEO_EMAIL=' .env | cut -d= -f2) with the install password (see .env)."
    ;;
  *)
    echo "Usage: sudo bash deploy/demo.sh load|erase"
    exit 1
    ;;
esac
