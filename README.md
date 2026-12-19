# WangiKiloan

Sistem pengelolaan laundry kiloan satu basis kode dengan tiga konfigurasi produk. Fitur dipilih lewat berkas konfigurasi sebelum deploy, bukan lewat menu di aplikasi.

## Konfigurasi produk

| Konfigurasi | Berkas | Fitur |
|---|---|---|
| P1 Dasar | `config/p1-dasar.json` | 11 fitur wajib |
| P2 Standar | `config/p2-standar.json` | 19 fitur |
| P3 Lengkap | `config/p3-lengkap.json` | 27 fitur |

Paket bersifat kumulatif. Standar memuat semua isi Dasar, Lengkap memuat semua isi Standar.

## Tautan live

Belum deploy. Dua konfigurasi live akan ditulis di sini beserta nama konfigurasinya sebelum penilaian, lengkap dengan akun demo tiap peran bila login dipakai.

## Teknologi

Frontend Next.js dengan React dan TypeScript, gaya tampilan CSS kustom, deploy di Vercel. Backend Go dengan Echo, PostgreSQL lewat pgx dan sqlc, migrasi goose, deploy sebagai image Docker di Railway region Singapura, satu project dengan PostgreSQL lewat jaringan privat. Pengembangan lokal sepenuhnya dengan Docker Compose tanpa memasang Go, Node.js, atau PostgreSQL di komputer pengembang.

## Menjalankan lokal

### Prasyarat

Hanya Docker dengan plugin Compose. Periksa dulu:

```sh
docker --version
docker compose version
git clone https://github.com/ShrlJamil/WangiKiloan.git
cd WangiKiloan
```

### Setup pertama kali

```sh
cp .env.example .env
docker compose up --build -d
docker compose ps
docker compose logs -f backend
```

Pengecekan `.env` berjalan di dalam Docker, tidak ada skrip terpisah.
Bila `.env` belum ada atau isinya belum lengkap, `docker compose up`
berhenti dengan pesan yang menyebut variabel yang kurang dan
mengarahkan membuat `.env` dari `.env.example`. Isi wajibnya
`PRODUCT_CONFIG`, `POSTGRES_DB`, `POSTGRES_USER`, dan
`POSTGRES_PASSWORD`, ditambah `SEED_DEMO_PASSWORD` bila
`SEED_DEMO=true`, serta `OWNER_PASSWORD` minimal 8 karakter bila
`OWNER_USERNAME` diisi, yang terakhir diperiksa entrypoint backend di
dalam kontainer sebelum migrasi. Berkas `.env` jangan pernah
di-commit.

Sesudah log backend menunjukkan server siap, periksa dari terminal lain:

```sh
curl http://localhost:8080/healthz
curl http://localhost:8080/api/config
```

Frontend dibuka di http://localhost:3000, backend di http://localhost:8080,
PostgreSQL di localhost:5432. Akun demo kasir terisi dari seed, kata
sandinya nilai `SEED_DEMO_PASSWORD` di `.env`. Akun owner dibaca dari
`OWNER_USERNAME`, `OWNER_PASSWORD`, dan `OWNER_NAMA` di `.env` lebih
dulu; bila kosong, fallback ke akun demo `pemilik` dengan kata sandi
`SEED_DEMO_PASSWORD`. Di produksi `OWNER_*` wajib diisi kata sandi kuat,
ganti dari bawaan demo, dan `.env` jangan pernah di-commit. Mengubah
`OWNER_PASSWORD` di `.env` lalu restart backend memperbarui kata sandi
owner, karena nilai `.env` adalah sumbernya.

### Migrasi dan seed

Keduanya otomatis tiap backend start lewat `backend/entrypoint.sh`,
tidak ada perintah wajib. Urutannya: PostgreSQL sehat, entrypoint
menjalankan `wangikiloan migrate`, lalu `wangikiloan seed` (seed dasar,
seed demo bila `SEED_DEMO=true`, lalu owner dari `.env`), baru
`wangikiloan serve` menerima request. Frontend memakai
`frontend/entrypoint.sh` yang menjalankan server Next.js standalone;
mode pengembangan tetap `next dev` lewat override Compose. Kegagalan
migrasi atau seed menghentikan start. Berkas migrasi ada di
`backend/migrations/` dan di-embed ke binary backend. Skema basis data
satu untuk semua paket, perbedaan paket datang dari `PRODUCT_CONFIG`.

Menjalankan seed manual, misalnya sesudah mengubah isi seed:

```sh
docker compose exec backend go run . seed
docker compose exec backend go run . seed --demo
```

Bentuk pertama menghormati `SEED_DEMO` di `.env`, bentuk kedua memaksa
seed demo. Keduanya tetap menerapkan owner dari `OWNER_*` sesudahnya.

Seed bersifat idempotent dan tidak menghapus data, jadi aman diulang.
Melihat versi migrasi yang sudah jalan:

```sh
docker compose exec postgres psql -U wangikiloan -d wangikiloan \
  -c "SELECT version_id, is_applied FROM goose_db_version ORDER BY id DESC LIMIT 5;"
```

Membuat migrasi baru: tambah berkas bernomor berikutnya di
`backend/migrations/`, misalnya `00002_nama_perubahan.sql`, dengan bagian
`-- +goose Up` dan `-- +goose Down`, lalu restart backend:

```sh
docker compose restart backend
docker compose logs -f backend
```

### Mengganti konfigurasi produk

Ubah `PRODUCT_CONFIG` di `.env` menjadi `/app/config/p2-standar.json` atau
`/app/config/p3-lengkap.json`, lalu:

```sh
docker compose up -d backend
curl http://localhost:8080/api/config
```

Seed data fitur paket yang baru aktif ikut terisi saat backend start itu,
karena isi seed mengikuti konfigurasi produk. Pemilihan fitur tetap
keputusan pengembang sebelum deploy, tidak ada toggle di UI.

## Anggota Kelompok 5

- Sahrul Jamil, NIM 10223024
- Syaira Diva Azzahra, NIM 10223037
- Muhammad Irfan, NIM 10223086
- Sovi Rahmawati, NIM 10223022

## Dokumen

- `docs/SRS.pdf` untuk SRS final
- `docs/arsitektur.md` untuk arsitektur
- `docs/planning.md` untuk rencana iterasi
- `docs/api.md` untuk daftar endpoint
- `docs/penggunaan-ai.md` untuk catatan penggunaan AI beserta prompt utuh
