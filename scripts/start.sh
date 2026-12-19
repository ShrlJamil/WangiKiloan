#!/bin/sh
# Start WangiKiloan after checking the .env file first.
# The entrypoint inside the container cannot see the host .env file,
# so the file check happens here before Compose starts.
set -eu
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "The .env file does not exist yet."
  echo "Create it from the example first:"
  echo ""
  echo "  cp .env.example .env"
  echo ""
  echo "Then open .env, review its contents, and run again:"
  echo ""
  echo "  ./scripts/start.sh"
  exit 1
fi

# Read one variable from .env without executing it as code.
read_value() {
  grep -E "^$1=" .env | tail -n 1 | cut -d= -f2- | tr -d '\r' || true
}

missing=""
require_value() {
  if [ -z "$(read_value "$1")" ]; then
    missing="$missing $1"
  fi
}

require_value PRODUCT_CONFIG
require_value POSTGRES_DB
require_value POSTGRES_USER
require_value POSTGRES_PASSWORD

seed_demo="$(read_value SEED_DEMO)"
if [ "$seed_demo" = "true" ] && [ -z "$(read_value SEED_DEMO_PASSWORD)" ]; then
  missing="$missing SEED_DEMO_PASSWORD"
fi

owner_username="$(read_value OWNER_USERNAME)"
owner_password="$(read_value OWNER_PASSWORD)"
if [ -n "$owner_username" ] && [ "${#owner_password}" -lt 8 ]; then
  missing="$missing OWNER_PASSWORD(minimum-8-characters)"
fi

if [ -n "$missing" ]; then
  echo "The .env file is incomplete. These variables are empty or too short:"
  for variable in $missing; do
    echo "  - $variable"
  done
  echo ""
  echo "Open the .env file and fill in the variables above, for example:"
  echo ""
  echo "  POSTGRES_PASSWORD=your-strong-password"
  echo ""
  echo "When everything is filled in, run ./scripts/start.sh again."
  echo "Remember, never commit the .env file."
  exit 1
fi

echo "The .env check passed, starting Docker Compose..."
exec docker compose up "$@"
