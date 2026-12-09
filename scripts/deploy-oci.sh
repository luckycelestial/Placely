#!/usr/bin/env bash
set -euo pipefail

# Placely OCI VM Deployment Script
# Note: On a single-instance PM2 fork deployment (instances: 1), reload/restart
# incurs a brief interruption (~1-3s) and is not zero-downtime.

APP_DIR="${APP_DIR:-$(pwd)}"
HEALTH_LIVE_URL="${HEALTH_LIVE_URL:-http://127.0.0.1:3000/api/health/live}"
HEALTH_READY_URL="${HEALTH_READY_URL:-http://127.0.0.1:3000/api/health/ready}"

cd "$APP_DIR"

PREV_COMMIT="$(git rev-parse HEAD)"
TARGET_COMMIT="${1:-$PREV_COMMIT}"
echo "[deploy] Previous commit: $PREV_COMMIT"
echo "[deploy] Target commit:   $TARGET_COMMIT"

if [ "$TARGET_COMMIT" != "$PREV_COMMIT" ]; then
  git fetch --all --tags
  git checkout "$TARGET_COMMIT"
fi

echo "[deploy] Installing dependencies from package-lock.json..."
npm ci --legacy-peer-deps

echo "[deploy] Validating Prisma schema & generating client..."
npx prisma validate
npx prisma generate

if [ "${APPLY_MIGRATIONS:-false}" = "true" ]; then
  echo "[deploy] Applying Prisma migrations (ensure DB backup was verified first)..."
  npx prisma migrate deploy
else
  echo "[deploy] Skipping migrations (set APPLY_MIGRATIONS=true to run prisma migrate deploy)."
fi

echo "[deploy] Building production bundle..."
npm run build

echo "[deploy] Reloading PM2 process..."
if command -v pm2 >/dev/null 2>&1; then
  pm2 startOrReload ecosystem.config.cjs --env production
  pm2 save
else
  echo "[deploy] WARNING: pm2 not found in PATH; skipping PM2 reload."
fi

echo "[deploy] Verifying liveness & readiness..."
for i in $(seq 1 15); do
  if curl -fsS "$HEALTH_LIVE_URL" >/dev/null && curl -fsS "$HEALTH_READY_URL" >/dev/null; then
    echo "[deploy] Health checks passed on attempt $i."
    echo "[deploy] Deployed commit: $(git rev-parse --short HEAD)"
    exit 0
  fi
  sleep 2
done

echo "[deploy] ERROR: Health checks failed after deployment. Previous commit was $PREV_COMMIT." >&2
exit 1
