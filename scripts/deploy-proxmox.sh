#!/usr/bin/env bash
# One-command zero-domain Gapr deploy on an Ubuntu 24.04 Proxmox VM
# Uses Tailscale Funnel for a free permanent HTTPS URL (no domain or router port forwarding needed!)
#
# Run inside the `web/` directory on your Proxmox Ubuntu VM:
#   chmod +x scripts/deploy-proxmox.sh
#   ./scripts/deploy-proxmox.sh
set -euo pipefail

echo "=== Gapr Proxmox Zero-Domain Deploy ==="

# 1. Install Docker if missing
if ! command -v docker >/dev/null 2>&1; then
  echo "[1/5] Installing Docker..."
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker "$USER" || true
fi

# 2. Install Tailscale if missing
if ! command -v tailscale >/dev/null 2>&1; then
  echo "[2/5] Installing Tailscale..."
  curl -fsSL https://tailscale.com/install.sh | sh
fi

# 3. Detect Tailscale DNS hostname for public HTTPS via Funnel
TS_DNS="$(tailscale status --json 2>/dev/null | grep -oE '"DNSName":\s*"[^"]+"' | head -n1 | sed -E 's/.*"([^"]+)".*/\1/' | sed 's/\.$//' || true)"
if [[ -z "$TS_DNS" ]]; then
  echo "Tailscale is not logged in on this VM yet. Run: sudo tailscale up --ssh"
  echo "Then re-run ./scripts/deploy-proxmox.sh"
  exit 1
fi
PUBLIC_URL="https://${TS_DNS}"
echo "[3/5] Detected permanent Tailscale HTTPS URL: ${PUBLIC_URL}"

# 4. Generate .env if missing
if [[ ! -f .env ]]; then
  PG_PASS="$(openssl rand -hex 24)"
  cat > .env <<EOF
POSTGRES_USER=gapr
POSTGRES_PASSWORD=${PG_PASS}
POSTGRES_DB=gapr
DATABASE_URL=postgresql://gapr:${PG_PASS}@db:5432/gapr
APP_URL=${PUBLIC_URL}
PORT=3000
BIND_HOST=127.0.0.1

# Optional Gmail App Password for magic-link emails (zero domain needed, 500/day free):
# Create at https://myaccount.google.com/apppasswords
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=
EOF
  echo "[4/5] Created .env with random Postgres password and APP_URL=${PUBLIC_URL}"
  echo "      (Edit .env to add your Gmail SMTP_USER & SMTP_PASS so friends receive sign-in links!)"
else
  echo "[4/5] Keeping existing .env"
fi

# 5. Build & start Gapr + Postgres 16 + automated daily backups, then expose via Tailscale Funnel
echo "[5/5] Starting Docker production stack + Tailscale Funnel..."
docker compose -f docker-compose.prod.yml --profile backups up -d --build
sudo tailscale funnel --bg 3000

echo ""
echo "✅ Gapr is LIVE at: ${PUBLIC_URL}"
echo "   Health check:   ${PUBLIC_URL}/api/health"
echo "   Daily backups:  ./backups/ (14-day retention)"
echo ""
echo "Next: add SMTP_USER & SMTP_PASS in .env (Gmail App Password), then run:"
echo "  docker compose -f docker-compose.prod.yml --profile backups up -d"
