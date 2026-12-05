# Deploying Gapr Beta on Proxmox / Docker (\$0/mo Infra)

Gapr is a self-contained **Next.js 16 + Prisma 7 + Postgres 16** app with zero paid third-party backend dependencies. Your Proxmox home server (e.g. X79 / i7-3930K / 32 GB RAM) can comfortably host a 50–200 friend beta with room to spare.

---

## Option A — Zero-Domain Launch (\$0 Total: Tailscale Funnel + Gmail SMTP)

Don't own a domain yet? You can launch on a **real, permanent public HTTPS URL** (`https://gapr.<your-tailnet>.ts.net`) in 5 minutes with zero router port forwarding:

1. Enable **HTTPS Certificates** and **Funnel** in your [Tailscale DNS settings](https://login.tailscale.com/admin/dns).
2. Create an Ubuntu 24.04 VM on Proxmox (4–6 vCPU, 12–16 GB RAM, 80 GB disk), install Tailscale (`sudo tailscale up --ssh`), and copy/clone `web/` onto the VM.
3. Run the 1-command bootstrap script:
   ```bash
   cd web
   chmod +x scripts/deploy-proxmox.sh
   ./scripts/deploy-proxmox.sh
   ```
4. Add a free **Gmail App Password** (from [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords), 500 emails/day free) to `web/.env` (`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=...`, `SMTP_PASS=...`), then restart:
   ```bash
   docker compose -f docker-compose.prod.yml --profile backups up -d
   ```

Your friends can now open `https://<vm-name>.<your-tailnet>.ts.net` on any phone or browser — **they do NOT need Tailscale installed**.

---

## Option B — Custom Domain Launch (Cloudflare Tunnel + R2 + Resend)

### 1. Prepare Your Environment

On your Proxmox Docker VM / LXC:

```bash
cd web
cp .env.example .env
```

Edit `.env` and set:
- `POSTGRES_PASSWORD` — generate with `openssl rand -hex 24`
- `APP_URL` — your public HTTPS URL (e.g. `https://gapr.yourdomain.com`)
- `RESEND_API_KEY` & `EMAIL_FROM` — free at [resend.com](https://resend.com) (3,000 magic-link emails/month for \$0; verify your domain's DKIM/SPF records)
- `CLOUDFLARE_TUNNEL_TOKEN` — create a free tunnel in Cloudflare Zero Trust pointing `gapr.yourdomain.com` → `http://web:3000` (zero port forwarding on your home router)
- `BIND_HOST="127.0.0.1"` — keeps port 3000 off your LAN when routing through Cloudflare Tunnel

---

## 2. Launch the Full Production Stack

```bash
docker compose -f docker-compose.prod.yml --profile tunnel --profile backups up -d --build
```

What this starts:
1. **`db`** (`postgres:16-alpine`) tuned for a 32 GB server (`shared_buffers=512MB`, `work_mem=16MB`) with persistent volume `gapr_pgdata`.
2. **`web`** (Next.js 16 production server) — automatically runs `prisma migrate deploy` on boot and exposes `GET /api/health`.
3. **`cloudflared`** — encrypted HTTPS tunnel straight to `http://web:3000` with Cloudflare edge caching for static assets and `/mountains/*.json`.
4. **`backup`** — daily compressed `pg_dump` to `web/backups/gapr-YYYYMMDD-HHMMSS.sql.gz` with automatic 14-day retention.

*(Optional)* Seed sample resorts/skiers on a fresh staging instance:
```bash
docker compose -f docker-compose.prod.yml exec web npm run db:seed
```

---

## 3. Health Monitoring (Node-RED / Uptime Kuma)

Poll `GET https://gapr.yourdomain.com/api/health` (or `http://127.0.0.1:3000/api/health` locally):

```json
{
  "ok": true,
  "db": "up",
  "uptimeS": 1420,
  "emailConfigured": true,
  "timestamp": "2026-12-03T04:50:00.000Z"
}
```

Returns HTTP `200` when healthy and `503` if Postgres is unreachable.

---

## 4. Security Hardening Included Out-of-the-Box

- **HTTP Security Headers** (`next.config.ts`): `Strict-Transport-Security`, `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy: geolocation=(self)` (allows browser GPS for Crew Radar & Snow Pulses while blocking third-party iframes).
- **Postgres-Backed Rate Limiting** (`src/lib/rateLimit.ts`): honors `CF-Connecting-IP` (Cloudflare Tunnel real visitor IPs) across login emails, uploads, global on-demand 3D terrain builds, Crew Radar pings, Snow Pulses, Line Cards, Tour Plans, Trip Polls, Fit updates, and full ZIP exports.
- **Dev-Only Demo Auth Guard**: `/api/auth/dev` and demo sign-in buttons are disabled automatically when `NODE_ENV=production`.
- **Magic-Link Security**: single-use SHA-256 hashed tokens (`LoginToken`), 15-minute TTL, `HttpOnly` + `Secure` + `SameSite=Lax` session cookies.

---

## 5. Manual Backup & Restore

```bash
chmod +x scripts/backup-db.sh
./scripts/backup-db.sh backup
./scripts/backup-db.sh restore backups/gapr-20261203-031500.sql.gz
```

*(Tip: rsync or Proxmox Backup Server `web/backups/` off-host weekly for peace of mind!)*

---

## 6. Updating to a New Version

```bash
git pull
docker compose -f docker-compose.prod.yml --profile tunnel --profile backups up -d --build
```

Prisma migrations apply automatically on startup with zero manual SQL steps.
