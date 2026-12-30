#!/bin/bash
set -e
BACKUP_DIR="/home/ubuntu/backups"
mkdir -p "$BACKUP_DIR"
DATE_STR=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="$BACKUP_DIR/supro_db_${DATE_STR}.sql.gz"

echo "[$(date)] Starting SuprO database backup..."
docker exec supro_db pg_dump -U postgres supro | gzip > "$BACKUP_FILE"
cp "$BACKUP_FILE" "$BACKUP_DIR/supro_db_backup_current.sql.gz"

# Retain only last 7 days of backups
find "$BACKUP_DIR" -type f -name "supro_db_*.sql.gz" -mtime +7 -delete

echo "[$(date)] Backup completed: $BACKUP_FILE ($(du -h "$BACKUP_FILE" | cut -f1))"
