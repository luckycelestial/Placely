#!/usr/bin/env bash
set -euo pipefail

# Placely Safe Application Rollback Script
# Rolls back application code and restarts PM2 without dropping database columns/data.

if [ $# -lt 1 ]; then
  echo "Usage: $0 <git-commit-or-tag>" >&2
  exit 1
fi

TARGET_REF="$1"
HEALTH_LIVE_URL="${HEALTH_LIVE_URL:-http://127.0.0.1:3000/api/health/live}"
HEALTH_READY_URL="${HEALTH_READY_URL:-http://127.0.0.1:3000/api/health/ready}"

echo "[rollback] Rolling back application code to $TARGET_REF..."
git checkout "$TARGET_REF"

echo "[rollback] Installing dependencies from lockfile..."
npm ci --legacy-peer-deps

echo "[rollback] Regenerating Prisma client & building..."
npx prisma generate
npm run build

echo "[rollback] Reloading PM2..."
if command -v pm2 >/dev/null 2>&1; then
  pm2 startOrReload ecosystem.config.cjs --env production
  pm2 save
else
  echo "[rollback] WARNING: pm2 not found in PATH; skipping PM2 reload."
fi

echo "[rollback] Verifying health endpoints..."
for i in $(seq 1 15); do
  if curl -fsS "$HEALTH_LIVE_URL" >/dev/null && curl -fsS "$HEALTH_READY_URL" >/dev/null; then
    echo "[rollback] Rollback verified at commit $(git rev-parse --short HEAD)."
    exit 0
  fi
  sleep 2
done

echo "[rollback] ERROR: Health checks failed after rollback." >&2
exit 1
