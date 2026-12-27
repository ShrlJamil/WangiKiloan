# Arsitektur WangiKiloan

Peta arsitektur dan alasan keputusan teknis yang sudah berjalan.
Cara menjalankan ada di `README.md`, rencana iterasi di
`docs/planning.md`, kontrak endpoint di `docs/api.md`, skema rinci di
`docs/skema-database.md`, aturan kerja agent di `AGENTS.md`.

## Gambaran besar

Satu basis kode, tiga konfigurasi produk kumulatif P1 Dasar, P2
Standar, P3 Lengkap. Paket dipilih pengembang lewat berkas konfigurasi
sebelum deploy, bukan toggle di UI, supaya klien tidak bisa
mengaktifkan paket lengkap sendiri. UI hanya untuk staff laundry,
pelanggan menerima notifikasi WhatsApp dan tautan pelacakan pada paket
terkait.

```text
Browser staff
  -> Frontend Next.js (port 3000), token cookie httpOnly
  -> Proxy route handler Next.js, meneruskan token dari cookie
  -> Backend Go Echo (port 8080), core + modul fitur, gating paket
  -> PostgreSQL 16, satu skema semua paket
```

## Frontend

- Next.js, React, TypeScript, CSS kustom, bukan Tailwind, supaya gaya
  mengikuti token desain sendiri tanpa utilitas yang tidak dipakai.
- Halaman menu per folder route di `frontend/app/(app)/`, kerangka di
  `frontend/components/AppShell.tsx` berisi sidebar desktop melayang,
  bottom navbar mobile, pemilih Cabang Aktif, dan menu akun.
- Menu dirender dari `GET /api/menu`, bukan hardcode, supaya menu
  mengikuti paket, peran, dan hasil checklist owner. Respons membawa
  label, `labelPendek`, `indukKode`, penanda `induk`, dan izin CRUD.
- Token login cookie httpOnly, browser tidak memegang token. Komponen
  client memanggil `/api/proxy/<path endpoint tanpa awalan /api/>`.
- Mode pengembangan `next dev` hot reload lewat
  `docker-compose.override.yml`, mode mirip produksi image standalone
  lewat `docker-compose.yml` saja.

## Backend

- Go dengan Echo, REST API JSON, hash kata sandi argon2.
- `backend/main.go` merakit router mengikuti konfigurasi produk,
  `backend/config-loader/` membaca dan memvalidasi `PRODUCT_CONFIG`.
- `backend/core/` fondasi yang selalu ada di semua paket: autentikasi,
  pelanggan, layanan, transaksi, nota, pembayaran inti, menu, peran,
  pengaturan, wilayah, laporan harian.
- Fitur opsional modul di `backend/features/`, satu fitur satu modul
  utuh, core tidak tahu nama fitur di luar kontrak modulnya.
- Endpoint fitur nonaktif tidak terdaftar dan dijawab 404, metode dan
  skema pembayaran digating fitur aktif.
- Perhitungan uang selalu di server. Sesi token acak disimpan sebagai
  hash di `sesi_pegawai`, berlaku 8 jam. Galat berbentuk
  `{"pesan": "..."}` bahasa Indonesia.

## Konfigurasi paket

`PRODUCT_CONFIG` di `.env` menunjuk `backend/config/p1-dasar.json`,
`p2-standar.json`, atau `p3-lengkap.json`. `GET /api/config` membalas
nama produk, jumlah fitur, dan fitur aktif. Pengaturan gerai di UI
hanya perilaku operasional, tidak pernah menghidupkan fitur, karena
pemilihan paket keputusan pengembang sebelum deploy.

## Basis data

- Satu skema untuk semua paket, tabel fitur Lengkap tetap ada pada P1,
  perbedaan paket dijaga lapisan aplikasi. Alasannya satu basis kode
  dan satu migrasi untuk semua konfigurasi live.
- Migrasi goose di `backend/migrations/` di-embed ke binary dan jalan
  lewat entrypoint sebelum seed dan server, kegagalan menghentikan
  start supaya server tidak listen di atas skema belum siap.
- Seed terpisah dari migrasi, idempotent upsert, isi demo mengikuti
  konfigurasi produk. Owner dari `.env` diterapkan sesudah seed demo.
- Uang BIGINT rupiah, berat NUMERIC kilogram, enumerasi TEXT dengan
  CHECK. Rincian tabel ada di `docs/skema-database.md`.

## Menu, peran, dan owner first

- Menu hidup di tabel `menu`. Delapan belas menu daun, empat datar dan
  lima induk dropdown Operasional, Promo, Pengelolaan, Laporan,
  Pengaturan, sembilan baris terlihat saat dropdown tertutup supaya
  sidebar tidak memanjang. Induk bukan halaman dan tidak masuk
  checklist peran.
- Label pendek kolom `label_pendek` hanya untuk bottom navbar mobile,
  label desktop tidak berubah.
- Peran `PEMILIK`, `ADMIN_CABANG`, `KASIR` di tabel `peran`, terhubung
  banyak ke banyak lewat `peran_pegawai`. Kurir bukan peran login,
  hanya penanggung jawab jadwal.
- Owner first: pemilik semua menu CRUD penuh dan terkunci, checklist
  `peran_menu` empat boolean CRUD hanya di sisi owner, admin cabang
  tidak bisa memperluas menunya sendiri. Di P1 dan P2 penegakan peran
  mati, di P3 menu tersaring peran.
- Perubahan checklist, pengaturan, pegawai, cabang, dan pembatalan
  transaksi tercatat di `log_audit`.

## Wilayah dan alamat

- Tabel `wilayah` swa-rujuk provinsi sampai desa atau kelurahan, seed
  hanya Jawa Barat 6.612 baris. Provinsi terkunci diturunkan dari
  alamat cabang pusat, karena laundry praktis tidak lintas provinsi
  dan pengisian alamat tidak selalu mulai dari provinsi.
- Di bawah desa, kampung, RT, RW, jalan, nomor, dan patokan teks
  bebas. Jadwal antar jemput menyimpan snapshot alamat asal dan tujuan
  supaya riwayat tidak berubah saat alamat pelanggan disunting.

## Alur request contoh

1. Staff login, backend memverifikasi argon2 dan membuat sesi.
2. Frontend menyimpan token cookie httpOnly, mengambil config, profil,
   dan menu.
3. Halaman mengambil data lewat proxy, backend memeriksa sesi, gating
   paket, dan peran, lalu membaca atau menulis PostgreSQL.
4. Jawaban JSON field bahasa Indonesia camelCase, daftar dibungkus
   `{"data": [...]}`.

## Docker dan deploy

Pengembangan lokal sepenuhnya Docker Compose. Pengecekan `.env` di
dalam Docker lewat variabel wajib Compose dan entrypoint backend,
tidak ada skrip host terpisah, supaya teman cukup satu perintah jalan.
Deploy direncanakan frontend di Vercel, backend image Docker dan
PostgreSQL di Railway region Singapura satu project jaringan privat,
image yang sama untuk konfigurasi berbeda.
