# WangiKiloan

Sistem pengelolaan laundry kiloan satu basis kode dengan tiga
konfigurasi produk. Fitur dipilih lewat berkas konfigurasi sebelum
deploy, bukan lewat menu di aplikasi.

> ## 🚀 COBA LANGSUNG, SUDAH LIVE
>
> | Konfigurasi | Tautan live | Isi |
> |---|---|---|
> | **P3 Lengkap** | **https://wangikiloan.web.id** | **27 fitur**, seluruh menu |
> | **P1 Dasar** | **https://dasar.wangikiloan.web.id** | **11 fitur wajib**, menu inti saja |
>
> **Akun demo kedua tautan:** `Owner`, `admin`, atau `kasir`,
> kata sandi `demo1234`.
>
> Keduanya satu basis kode yang sama, perbedaannya hanya berkas
> konfigurasi produk saat deploy, `p3-lengkap.json` lawan
> `p1-dasar.json`. Menu dan endpoint fitur Lengkap benar-benar
> tidak ada di Dasar, bukan sekadar disembunyikan.

## Konfigurasi produk

| Konfigurasi | Berkas | Fitur |
|---|---|---|
| P1 Dasar | `backend/config/p1-dasar.json` | 11 fitur wajib |
| P2 Standar | `backend/config/p2-standar.json` | 19 fitur |
| P3 Lengkap | `backend/config/p3-lengkap.json` | 27 fitur |

Paket bersifat kumulatif. Standar memuat semua isi Dasar, Lengkap
memuat semua isi Standar.

## Teknologi

Frontend Next.js, React, TypeScript, CSS kustom, deploy di Vercel.
Backend Go dengan Echo, PostgreSQL lewat pgx, migrasi goose, deploy
image Docker di Railway region Singapura. Pengembangan lokal
sepenuhnya Docker Compose.

## Menjalankan lokal

Prasyarat hanya Docker dengan plugin Compose.

```sh
git clone https://github.com/ShrlJamil/WangiKiloan.git
cd WangiKiloan
cp .env.example .env
docker compose up --build -d
docker compose ps
curl http://localhost:8080/healthz
curl http://localhost:8080/api/config
```

Frontend http://localhost:3000, backend http://localhost:8080,
PostgreSQL localhost:5432. Pengecekan `.env` berjalan di dalam
Docker, bila belum ada atau isinya kurang Compose berhenti menyebut
variabel yang kurang. Isi wajib `PRODUCT_CONFIG`, `POSTGRES_DB`,
`POSTGRES_USER`, `POSTGRES_PASSWORD`, ditambah `SEED_DEMO_PASSWORD`
bila `SEED_DEMO=true`, serta `OWNER_PASSWORD` minimal 8 karakter bila
`OWNER_USERNAME` diisi. Berkas `.env` jangan pernah di-commit.

Akun demo `pemilik`, `admin`, `kasir` kata sandinya nilai
`SEED_DEMO_PASSWORD` di `.env`, bawaan `demo1234`. Owner dibaca dari
`OWNER_USERNAME`, `OWNER_PASSWORD`, dan `OWNER_NAMA` lebih dulu,
kosong berarti fallback demo `pemilik`. Di produksi wajib kata sandi
kuat.

Migrasi dan seed otomatis tiap backend start lewat entrypoint,
urutannya migrasi, seed, baru server. Seed manual bila perlu:

```sh
docker compose exec backend go run . seed
docker compose exec backend go run . seed --demo
```

Mengganti konfigurasi produk: ubah `PRODUCT_CONFIG` di `.env`,
contoh `/app/config/p3-lengkap.json`, lalu
`docker compose up -d backend`.

## Anggota Kelompok 5

- Sahrul Jamil, NIM 10223024
- Syaira Diva Azzahra, NIM 10223037
- Muhammad Irfan, NIM 10223086
- Sovi Rahmawati, NIM 10223022

## Dokumen

- `AGENTS.md` untuk petunjuk AI agent dan aturan kerja
- `docs/architecture.md` untuk arsitektur dan keputusan teknis
- `docs/planning.md` untuk rencana iterasi
- `docs/api.md` untuk kontrak endpoint
- `docs/skema-database.md` untuk skema basis data
- `frontend/README.md` untuk cara mengisi halaman frontend
- `docs/penggunaan-ai.md` untuk catatan penggunaan AI
