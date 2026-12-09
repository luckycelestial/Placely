#!/usr/bin/env bash
set -euo pipefail

# Placely Encrypted Off-VM PostgreSQL Backup Script
# - Prevents overlapping runs using flock
# - Dumps auth + public schemas to a private temporary directory
# - Encrypts with AES-256-GCM before upload (never stores key alongside backup)
# - Verifies uploaded object size and SHA-256 checksum
# - Prunes old off-VM backups ONLY after verified upload
# - Always cleans up temporary plaintext files on exit/failure

LOCK_FILE="${BACKUP_LOCK_FILE:-/tmp/placely-backup.lock}"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo '{"status":"SKIPPED","reason":"Another backup run is already in progress."}' >&2
  exit 1
fi

if [ -z "${DIRECT_URL:-}" ]; then
  echo '{"status":"FAILED","error":"DIRECT_URL must be set (port 5432 direct PostgreSQL connection)."}' >&2
  exit 1
fi

if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo '{"status":"FAILED","error":"BACKUP_ENCRYPTION_KEY must be set."}' >&2
  exit 1
fi

STAGE_DIR="$(mktemp -d /tmp/placely-backup-XXXXXX)"
chmod 700 "$STAGE_DIR"

cleanup() {
  rm -rf "$STAGE_DIR"
}
trap cleanup EXIT INT TERM

STAMP="$(date -u +%Y%m%d_%H%M%S)"
PLAIN_DUMP="${STAGE_DIR}/placely_${STAMP}.dump"

pg_dump "$DIRECT_URL" \
  --schema=auth \
  --schema=public \
  --format=custom \
  --no-owner \
  --no-acl \
  -f "$PLAIN_DUMP"

if [ ! -s "$PLAIN_DUMP" ]; then
  echo '{"status":"FAILED","error":"pg_dump produced an empty or missing archive."}' >&2
  exit 1
fi

npx tsx scripts/backup-cli.ts upload --input "$PLAIN_DUMP" --stamp "$STAMP"
