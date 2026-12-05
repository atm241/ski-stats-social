#!/usr/bin/env bash
# One-command deploy from your Mac to Proxmox VM 100 (gapr).
# Usage: ./scripts/deploy-live.sh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REMOTE_HOST="${GAPR_HOST:-ubuntu@100.119.60.83}"
REMOTE_DIR="${GAPR_DIR:-/opt/gapr}"

echo "▶ Syncing web/ to ${REMOTE_HOST}:${REMOTE_DIR}..."
rsync -az --delete \
  --exclude node_modules \
  --exclude .next \
  --exclude .env \
  --exclude mobile \
  --exclude backups \
  --exclude .git \
  "${ROOT_DIR}/" "${REMOTE_HOST}:${REMOTE_DIR}/"

echo "▶ Rebuilding and restarting gapr-web-1..."
ssh "${REMOTE_HOST}" "cd ${REMOTE_DIR} && docker compose -f docker-compose.prod.yml --profile backups up -d --build web"

echo "▶ Checking health..."
ssh "${REMOTE_HOST}" "for i in \$(seq 1 15); do curl -fsS http://127.0.0.1:3000/api/health && echo '' && exit 0; sleep 2; done; exit 1"
echo "✅ Deployed live!"
