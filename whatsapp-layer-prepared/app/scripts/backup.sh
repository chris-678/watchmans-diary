#!/usr/bin/env bash
# WCCRM unified app — database backup (Diary + public website tables).
# Usage: ./scripts/backup.sh [db_path] [backup_dir]
# Takes a consistent online snapshot (SQLite VACUUM INTO), gzips it, keeps 30 days.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DB_PATH="${1:-${DB_PATH:-$APP_DIR/data/wccrm.db}}"
BACKUP_DIR="${2:-${BACKUP_DIR:-$APP_DIR/backups}}"
NODE_BIN="${NODE_BIN:-/usr/local/node22/bin/node}"
[ -x "$NODE_BIN" ] || NODE_BIN="$(command -v node)"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
SNAP="$BACKUP_DIR/wccrm-$STAMP.db"
"$NODE_BIN" -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1]);db.exec(\"VACUUM INTO '\"+process.argv[2].replace(/'/g,\"''\")+\"'\");db.close();" "$DB_PATH" "$SNAP"
gzip -f "$SNAP"
# Retention: keep 30 days of snapshots.
find "$BACKUP_DIR" -name 'wccrm-*.db.gz' -mtime +30 -delete
echo "Backup written: $SNAP.gz"
