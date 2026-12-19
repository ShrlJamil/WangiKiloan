#!/bin/sh
# Entrypoint backend WangiKiloan: migrasi, lalu seed, lalu server.
# Kegagalan migrasi atau seed menghentikan start (set -e), server tidak
# pernah listen di atas skema yang belum siap. Basis data yang belum
# menerima koneksi ditunggu oleh binary backend sendiri (retry ping).
set -eu

# Pengecekan variabel wajib yang sampai ke kontainer. Berkas .env di
# host tidak terlihat dari sini, pengecekan berkasnya di scripts/start.sh.
for variabel in PRODUCT_CONFIG DATABASE_URL; do
  eval "nilai=\${$variabel:-}"
  if [ -z "$nilai" ]; then
    echo "[entrypoint] variabel $variabel kosong, periksa .env lalu jalankan ./scripts/start.sh" >&2
    exit 1
  fi
done
if [ "${SEED_DEMO:-}" = "true" ] && [ -z "${SEED_DEMO_PASSWORD:-}" ]; then
  echo "[entrypoint] SEED_DEMO=true tetapi SEED_DEMO_PASSWORD kosong, isi di .env" >&2
  exit 1
fi
if [ -n "${OWNER_USERNAME:-}" ] && [ "${#OWNER_PASSWORD}" -lt 8 ]; then
  echo "[entrypoint] OWNER_USERNAME diisi tetapi OWNER_PASSWORD kurang dari 8 karakter, periksa .env" >&2
  exit 1
fi

if [ -x /app/wangikiloan ]; then
  BIN="/app/wangikiloan"
else
  # Mode pengembangan Compose: kode terpasang sebagai volume di /src.
  BIN="go run ."
fi

# Argumen eksplisit diteruskan apa adanya, misalnya:
#   docker compose run --rm backend seed --demo
if [ "$#" -gt 0 ]; then
  exec $BIN "$@"
fi

echo "[entrypoint] menjalankan migrasi..."
$BIN migrate
echo "[entrypoint] menjalankan seed (dasar, owner dari .env, demo bila SEED_DEMO=true)..."
$BIN seed
echo "[entrypoint] memulai server backend..."
exec $BIN serve
