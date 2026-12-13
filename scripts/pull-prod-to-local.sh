#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

for cmd in pg_dump pg_restore npx; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required command '$cmd' is not installed." >&2
    exit 1
  fi
done

# Load local DIRECT_URL from .env if not already set in the environment
if [[ -z "${LOCAL_DIRECT_URL:-}" && -f .env ]]; then
  LOCAL_DIRECT_URL="$(grep -E '^DIRECT_URL=' .env | head -n1 | cut -d'=' -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" || true)"
fi
LOCAL_DIRECT_URL="${LOCAL_DIRECT_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

# Strict safety check: never allow restoring into a non-local database
LOCAL_HOST="$(printf '%s' "$LOCAL_DIRECT_URL" | sed -E 's|^[^:]+://([^@]+@)?(\[[^]]+\]|[^:/?]+).*|\2|')"
if [[ "$LOCAL_HOST" != "127.0.0.1" && "$LOCAL_HOST" != "localhost" && "$LOCAL_HOST" != "[::1]" ]]; then
  echo "ERROR: Refusing to restore into non-local host '$LOCAL_HOST'. Target must be localhost or 127.0.0.1." >&2
  exit 1
fi

# Resolve PROD_DIRECT_URL from env or .env.prod (never committed)
if [[ -z "${PROD_DIRECT_URL:-}" && -f .env.prod ]]; then
  PROD_DIRECT_URL="$(grep -E '^DIRECT_URL=' .env.prod | head -n1 | cut -d'=' -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" || true)"
fi

if [[ -z "${PROD_DIRECT_URL:-}" ]]; then
  if [[ -t 0 ]]; then
    echo "Enter Production Supabase DIRECT_URL (postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres):"
    read -r -s PROD_DIRECT_URL
    echo ""
  else
    echo "ERROR: PROD_DIRECT_URL is not set." >&2
    echo "Run: PROD_DIRECT_URL=\"postgresql://...\" npm run db:pull-prod" >&2
    echo "Or save DIRECT_URL=... in .env.prod (gitignored)." >&2
    exit 1
  fi
fi

PROD_HOST="$(printf '%s' "$PROD_DIRECT_URL" | sed -E 's|^[^:]+://([^@]+@)?(\[[^]]+\]|[^:/?]+).*|\2|')"
if [[ -z "$PROD_HOST" || "$PROD_HOST" == "127.0.0.1" || "$PROD_HOST" == "localhost" ]]; then
  echo "ERROR: PROD_DIRECT_URL must point to the remote production database, not '$PROD_HOST'." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
DUMP_FILE="$TMP_DIR/prod.dump"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

echo "[1/3] Dumping production schemas (auth, public) from $PROD_HOST..."
pg_dump "$PROD_DIRECT_URL" \
  --schema=auth \
  --schema=public \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="$DUMP_FILE"

echo "[2/3] Restoring into local PostgreSQL ($LOCAL_HOST)..."
if ! pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  --dbname="$LOCAL_DIRECT_URL" \
  "$DUMP_FILE"; then
  echo "WARNING: pg_restore reported non-fatal warnings (common for Supabase auth system objects)." >&2
fi

echo "[3/3] Regenerating Prisma client..."
npx prisma generate >/dev/null

echo "Done! Local database now mirrors production (auth + public schemas)."
