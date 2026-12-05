#!/usr/bin/env bash
# Manual or cron Postgres backup / restore helper for self-hosted Gapr
# Usage:
#   ./scripts/backup-db.sh backup                 # writes ./backups/gapr-YYYYMMDD-HHMMSS.sql.gz
#   ./scripts/backup-db.sh restore backups/x.gz   # restores a gzipped dump into running db container
set -euo pipefail

COMPOSE="docker compose -f docker-compose.prod.yml"
CMD="${1:-backup}"
BACKUP_DIR="./backups"
mkdir -p "$BACKUP_DIR"

if [[ "$CMD" == "backup" ]]; then
  STAMP="$(date -u +%Y%m%d-%H%M%S)"
  OUT="$BACKUP_DIR/gapr-${STAMP}.sql.gz"
  $COMPOSE exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-acl' | gzip -9 > "$OUT"
  find "$BACKUP_DIR" -name 'gapr-*.sql.gz' -mtime +14 -delete
  echo "Saved backup: $OUT"
  # Optional off-site sync to Backblaze B2 / Cloudflare R2 when RCLONE_REMOTE is set (e.g. b2:gapr-backups)
  if [[ -n "${RCLONE_REMOTE:-}" ]] && command -v rclone >/dev/null 2>&1; then
    rclone copy "$OUT" "$RCLONE_REMOTE" && echo "Synced off-site to $RCLONE_REMOTE"
  fi
elif [[ "$CMD" == "restore" ]]; then
  FILE="${2:?Provide path to a .sql.gz backup file}"
  [[ -f "$FILE" ]] || { echo "Backup file not found: $FILE" >&2; exit 1; }
  echo "Restoring $FILE into gapr database..."
  gunzip -c "$FILE" | $COMPOSE exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
  echo "Restore complete."
else
  echo "Usage: $0 [backup | restore <file.sql.gz>]" >&2
  exit 1
fi
