#!/bin/sh
# Entrypoint frontend WangiKiloan: persiapan minimal, lalu server
# Next.js standalone. Mode pengembangan tetap next dev lewat override
# Compose dan tidak memakai berkas ini.
set -eu

if [ "$#" -gt 0 ]; then
  exec "$@"
fi

echo "[entrypoint] memulai server frontend di port ${PORT:-3000}..."
exec node server.js
