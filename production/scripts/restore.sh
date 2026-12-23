#!/usr/bin/env bash
# The Watchman's Diary — restore a backup snapshot.
# Usage: ./scripts/restore.sh <backup.db.gz> [db_path]
# Stops the service, preserves the current DB as .pre-restore, restores, restarts.
set -euo pipefail
BACKUP_FILE="${1:?Usage: restore.sh <backup.db.gz> [db_path]}"
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DB_PATH="${2:-${DB_PATH:-$APP_DIR/data/watchmans-diary.db}}"
SERVICE="${SERVICE:-watchmans-diary}"
echo "Stopping $SERVICE ..."
systemctl stop "$SERVICE" || true
if [ -f "$DB_PATH" ]; then
  cp "$DB_PATH" "$DB_PATH.pre-restore-$(date +%Y%m%d-%H%M%S)"
  echo "Current database preserved as $DB_PATH.pre-restore-*"
fi
gunzip -c "$BACKUP_FILE" > "$DB_PATH"
rm -f "$DB_PATH-wal" "$DB_PATH-shm"
echo "Starting $SERVICE ..."
systemctl start "$SERVICE"
sleep 2
curl -fsS http://127.0.0.1:8788/api/setup/status && echo && echo "Restore complete and service responding."
