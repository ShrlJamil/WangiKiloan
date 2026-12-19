#!/bin/sh
# WangiKiloan frontend entrypoint: minimal preparation, then the
# Next.js standalone server. Development mode still runs next dev
# through the Compose override and does not use this file.
set -eu

if [ "$#" -gt 0 ]; then
  exec "$@"
fi

echo "[entrypoint] starting the frontend server on port ${PORT:-3000}..."
exec node server.js
