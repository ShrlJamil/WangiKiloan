# Rencana Pengembangan WangiKiloan

Rencana iterasi Kelompok 5 untuk Tugas 2 RPL Spesifik Domain, tenggat
8 Januari 2027 pukul 23.59 WIB. Dokumen ini hanya rencana dan keadaan
pekerjaan. Arsitektur ada di `docs/architecture.md`, aturan kerja di
`AGENTS.md`, cara menjalankan di `README.md`.

## Arah pengembangan

- Lengkap first: fitur dibangun dan diuji di P3 Lengkap, lalu P2 dan
  P1 hasil mengurangi lewat konfigurasi.
- Lima batasan lintas pohon dijaga konfigurasi: C1 Notifikasi
  WhatsApp membutuhkan Tautan Pelacakan, C2 Antar Jemput dan C3
  Pengingat membutuhkan Notifikasi WhatsApp, C4 Banyak Cabang
  membutuhkan Hak Akses, C5 Laporan Bisnis Lanjutan membutuhkan
  Banyak Cabang atau Paket Langganan dan Saldo.

## Pembagian kerja

- Base dan backend dikerjakan Sahrul bersama asistennya.
- Halaman frontend dikerjakan anggota kelompok lain mengikuti task
  Notion dan desain Figma Make, konsistensinya dipantau Sahrul.
  Penanggung jawab tiap task belum ditetapkan.

## Iterasi yang sudah selesai

### Kerangka repo dan Docker

Struktur repo, Docker Compose pengembangan dan mirip produksi,
entrypoint migrasi seed server, pengecekan `.env` di dalam Docker,
owner dari `.env` dengan fallback demo.

### Skema dan REST API

Skema mengikuti Bab 3 SRS, seluruh endpoint bisnis Tabel 7.2 Bab 7
beserta endpoint modular tambahan, gating paket, transaksi,
pembayaran, nota, voucher, poin, saldo, antar jemput, absensi,
komisi, stok, laporan, pengaturan gerai berjalan di backend.

### Menu, peran, pengaturan, wilayah

Menu dari tabel dengan dropdown sembilan baris dan label pendek
mobile, peran banyak ke banyak, checklist owner, pengaturan
kunci-nilai, wilayah Jawa Barat terkunci, alamat terstruktur,
riwayat status, pesan WhatsApp, lampiran, log audit.

### Frontend shell dan desain

Login nyata, sidebar melayang, menu dari API, mode compact, dropdown
cabang, menu akun, profil, bottom navbar mobile, animasi hover dan
pill simple slide. Delapan belas halaman menu kosong siap diisi.
Desain Figma Make lengkap 18 menu, data contoh konsisten, aksi tabel
titik tiga vertikal.

## Iterasi berjalan, lima halaman pertama

Lima task Notion status To Do, penanggung jawab belum ditetapkan,
implementasi dimulai 20 Desember 2026: Transaksi, Pengambilan,
Pelanggan, Layanan dan Tarif, Laporan Harian. Tiap task berisi
checklist, batasan, dan screenshot desain acuan.

## Iterasi berikutnya

### Tiga belas menu sisa

Antar Jemput, Pengingat Pelanggan, Promo dan Voucher, Paket
Langganan, Program Loyalitas, Pegawai, Absensi dan Komisi, Cabang,
Stok Bahan, Laporan Bisnis, Pengaturan Gerai, Peran dan Menu, Log
Audit. Task Notion dibuat menyusul, pembagian orang belum diputuskan.

### Penyelesaian backend

- Penegakan checklist peran pada endpoint bisnis, saat ini baru menu
  dan endpoint pengelolaan.
- Hook modular keluar dari core, registry dan config-loader generik,
  metode pembayaran menjadi modul.
- Aturan angka hardcode pindah ke pengaturan modul.
- Zona ongkos antar jemput per kecamatan belum diputuskan, ongkos
  masih manual per jadwal.
- Seed demo kaya per paket, godog bahasa Indonesia, CI GitHub
  Actions belum dibuat.

### Cek pengurangan paket

Sesudah fitur Lengkap selesai, jalankan P2 lalu P1 membuktikan menu
dan endpoint fitur di atasnya tidak bocor dan batasan C1 sampai C5
tetap dijaga.

### Deploy dua konfigurasi live

Frontend Vercel, backend dan PostgreSQL Railway Singapura. Trial
Railway diaktifkan selambat mungkin menjelang deploy akhir Desember
2026, tanggal persis dan paket dua konfigurasi live belum diputuskan.

## Kriteria selesai tiap iterasi

- Berjalan di P3 dengan data nyata API, loading kosong error
  ditangani, format Indonesia, mobile tidak overflow.
- Uji peran terkait dan pemeriksaan kode lolos, buktinya dilaporkan.
- Masuk lewat branch baru dan pull request ke `DEVELOPMENT` mengikuti
  aturan di `AGENTS.md`.
