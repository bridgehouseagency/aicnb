#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 22.04 or 24.04 server for the AIAC-NB platform.
# Run from the project folder, as root:   sudo bash deploy/install.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$(id -u)" -ne 0 ]; then echo "Please run with sudo."; exit 1; fi

# Small servers (1 GB) can run out of memory while building; add 2 GB of swap once.
if [ "$(swapon --show --noheadings | wc -l)" -eq 0 ] && [ ! -f /swapfile ]; then
  echo "==> Adding a 2 GB swap file"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> Installing Docker (official Docker repository)"
if ! command -v docker >/dev/null 2>&1; then
  apt-get update
  apt-get install -y ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi

echo "==> Turning on automatic security updates"
apt-get install -y unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "==> Firewall: allow only SSH, HTTP and HTTPS"
if command -v ufw >/dev/null 2>&1; then
  ufw allow OpenSSH
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw --force enable
fi

if [ ! -f .env ]; then
  echo "==> Creating settings (.env)"
  # Without a DNS record yet, a free address made from this server's IP works
  # right away (e.g. 159-203-12-34.sslip.io). Switch later with deploy/change-address.sh.
  IP=$(curl -fsS --max-time 3 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address 2>/dev/null \
    || curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)
  if printf '%s' "$IP" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$'; then
    SUGGESTED="$(printf '%s' "$IP" | tr . -).sslip.io"
    echo "  No DNS record yet? Press Enter to use the temporary address ${SUGGESTED}."
    echo "  If admin.aiacnb.ca already points to this server, type admin.aiacnb.ca instead."
  else
    SUGGESTED=admin.aiacnb.ca
  fi
  read -r -p "Web address for the platform [${SUGGESTED}]: " DOMAIN
  DOMAIN=${DOMAIN:-$SUGGESTED}
  read -r -p "CEO email (first login) [ceo@aiacnb.ca]: " CEO_EMAIL
  CEO_EMAIL=${CEO_EMAIL:-ceo@aiacnb.ca}
  read -r -p "CEO full name: " CEO_NAME
  CEO_PASSWORD="$(openssl rand -base64 12 | tr -d '/+=')A1"
  cat > .env <<EOF
DOMAIN=${DOMAIN}
AICNB_CEO_EMAIL=${CEO_EMAIL}
AICNB_CEO_NAME=${CEO_NAME}
AICNB_CEO_PASSWORD=${CEO_PASSWORD}
EOF
  chmod 600 .env
  echo
  echo "  First CEO sign-in:  ${CEO_EMAIL}"
  echo "  Temporary password: ${CEO_PASSWORD}"
  echo "  (write it down now; you will choose a new one at first sign-in)"
  echo
fi

echo "==> Building and starting the platform"
docker compose up -d --build

DOMAIN=$(grep '^DOMAIN=' .env | cut -d= -f2)
echo
echo "Done. Open https://${DOMAIN} in a browser."
case "$DOMAIN" in
  *.sslip.io) echo "This is a temporary address. Once admin.aiacnb.ca points here, run: sudo bash deploy/change-address.sh admin.aiacnb.ca" ;;
  *) echo "The HTTPS certificate is requested automatically; this works once the DNS record for ${DOMAIN} points to this server." ;;
esac
echo "To show the platform with sample data: sudo bash deploy/demo.sh load"
