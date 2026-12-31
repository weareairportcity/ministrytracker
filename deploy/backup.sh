#!/usr/bin/env bash
# Nightly database backup. Cron: 0 2 * * * /opt/ministrytracker/deploy/backup.sh
# Copies to Spaces when rclone has a remote called "spaces" and BACKUP_BUCKET is set.
set -euo pipefail
umask 077 # backups hold everyone's names and numbers
cd "$(dirname "$0")/.."
mkdir -p backups
file="backups/ministry-$(date -u +%Y%m%d-%H%M).dump"
docker compose exec -T db pg_dump -U ministry -Fc ministry > "$file.part"
mv "$file.part" "$file"
if [ -n "${BACKUP_BUCKET:-}" ]; then rclone copy "$file" "spaces:$BACKUP_BUCKET/db/"; else echo "Kept on this droplet only: set BACKUP_BUCKET to copy it to Spaces" >&2; fi
find backups -name 'ministry-*.dump' -mtime +14 -delete
