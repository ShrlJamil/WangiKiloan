#!/bin/sh
# WangiKiloan backend entrypoint: check the environment, run
# migrations, run the seed, then start the server. A failed check,
# migration, or seed stops the start (set -e), so the server never
# listens on top of a schema that is not ready. Waiting for the
# database to accept connections is handled by the backend binary
# itself (ping retry).
set -eu

# Required variables that reach the container. Docker Compose also
# refuses to start when these are missing from .env, this is the
# in-container guard for values Compose cannot check conditionally.
for variable in PRODUCT_CONFIG DATABASE_URL; do
  eval "value=\${$variable:-}"
  if [ -z "$value" ]; then
    echo "[entrypoint] $variable is empty. Create the .env file first with: cp .env.example .env then fill it in and run docker compose up --build -d again" >&2
    exit 1
  fi
done
if [ "${SEED_DEMO:-}" = "true" ] && [ -z "${SEED_DEMO_PASSWORD:-}" ]; then
  echo "[entrypoint] SEED_DEMO=true but SEED_DEMO_PASSWORD is empty, fill it in .env" >&2
  exit 1
fi
if [ -n "${OWNER_USERNAME:-}" ] && [ "${#OWNER_PASSWORD}" -lt 8 ]; then
  echo "[entrypoint] OWNER_USERNAME is set but OWNER_PASSWORD is shorter than 8 characters, check .env" >&2
  exit 1
fi

if [ -x /app/wangikiloan ]; then
  BIN="/app/wangikiloan"
else
  # Compose development mode: the code is mounted as a volume at /src.
  BIN="go run ."
fi

# Explicit arguments are passed through as-is, for example:
#   docker compose run --rm backend seed --demo
if [ "$#" -gt 0 ]; then
  exec $BIN "$@"
fi

echo "[entrypoint] running migrations..."
$BIN migrate
echo "[entrypoint] running seed (base, owner from .env, demo when SEED_DEMO=true)..."
$BIN seed
echo "[entrypoint] starting the backend server..."
exec $BIN serve
