# Skema Database WangiKiloan

Skema mengikuti 23 kelas Bab 3 SRS. Satu skema untuk semua paket, perbedaan
Dasar, Standar, dan Lengkap diatur konfigurasi produk di lapisan aplikasi.
Uang disimpan sebagai BIGINT rupiah, berat sebagai NUMERIC kilogram,
enumerasi Bab 3 disimpan sebagai TEXT dengan CHECK.

## Pemetaan kelas ke tabel

| Kelas Bab 3 | Tabel | Catatan |
|---|---|---|
| Orang | tidak ada | Kelas induk abstrak, atributnya ada di pelanggan dan pegawai |
| Pelanggan | `pelanggan` | Unik pada kombinasi nama dan nomor telepon |
| Pegawai | `pegawai` | Peran KASIR, status aktif menentukan boleh login |
| Pemilik | `pegawai` | Peran PEMILIK, fitur Hak Akses Pemilik dan Pegawai |
| Cabang | `cabang` | Fitur Banyak Cabang, seed cabang PUSAT selalu ada |
| LayananLaundry | `layanan` | Jenis KILOAN memakai tarif per kg, SATUAN memakai tarif per item |
| TransaksiLaundry | `transaksi` | Kelas pusat, nomor nota unik, token pelacakan unik |
| DetailTransaksi | `detail_transaksi` | Tarif dikunci saat transaksi dibuat |
| ProsesPengerjaan | `proses_pengerjaan` | Satu baris per tahap per transaksi |
| Pembayaran | `pembayaran` | Metode dan skema mengikuti fitur aktif |
| Nota | `nota` | Tepat satu nota per transaksi, rangkap dua |
| ItemPakaian | `item_pakaian` | Fitur Pencatatan Item Pakaian |
| Promo | `promo` | Aturan diskon dan masa berlaku |
| Voucher | `voucher` | Kode unik, dipakai paling banyak satu transaksi |
| PaketLangganan | `paket_langganan` | Definisi paket saldo dan kuota |
| SaldoPelanggan | `saldo_pelanggan` | Sisa saldo dan kuota, tidak boleh negatif |
| riwayat mutasi saldo | `mutasi_saldo` | Pembelian, pemotongan, penyesuaian |
| Kurir | `pegawai` | Peran KURIR |
| JadwalAntarJemput | `jadwal_antar_jemput` | Penjemputan dan pengantaran |
| StokBahan | `stok_bahan` | Per cabang, tidak boleh negatif |
| Absensi | `absensi` | Satu baris per pegawai per tanggal |
| KomisiPegawai | `komisi_pegawai` | Aturan dan total per periode |
| PoinLoyalitas | `poin_loyalitas` | Perolehan dan penukaran poin |
| PengingatPelanggan | `pengingat_pelanggan` | Batas hari dan status kirim |
| token sesi login | `sesi_pegawai` | Tabel teknis, hash token dan kedaluwarsa |

Fitur Notifikasi WhatsApp, Tautan Pelacakan Pelanggan, Laporan Harian
Sederhana, dan Laporan Bisnis Lanjutan tidak punya tabel tersendiri sesuai
Bab 3, karena hasilnya olahan data transaksi dan status proses.

## Aturan yang dijaga basis data

- Nomor nota, kode layanan, kode cabang, kode voucher, dan username unik.
- Voucher terhubung ke paling banyak satu transaksi.
- Kuantitas detail transaksi positif, subtotal dan total tidak negatif.
- Saldo, kuota, dan stok bahan tidak boleh negatif.
- Tahap proses unik per transaksi dan waktu selesai tidak mendahului mulai.
- Pembayaran metode SALDO wajib menunjuk saldo pelanggan.
- Absensi unik per pegawai per tanggal.

Aturan yang butuh konteks konfigurasi produk, seperti metode pembayaran
yang aktif per paket dan urutan tahap proses, dijaga lapisan aplikasi.

## Pembaruan modular 2026-12-19, migrasi 00003 sampai 00005

Peran terpisah dari pegawai meniru Sedigi: `peran` (PEMILIK, ADMIN_CABANG,
KASIR), `peran_pegawai` banyak ke banyak, kolom `pegawai.peran` dihapus.
Kurir bukan peran login, pegawai kurir demo tetap ada tanpa peran sebagai
penanggung jawab jadwal. Menu dari tabel `menu` dan `peran_menu` empat
boolean CRUD, owner first, checklist hanya di owner, baris pemilik terkunci.
Menu berkelompok dropdown memakai `induk_kode`: baris induk berpath kosong
bukan halaman dan tidak punya baris `peran_menu`, anaknya menu daun biasa.
Induk hanya tampil bila ada anak yang lolos gating paket dan peran.
Pengaturan generalisasi dari `pengaturan_gerai` menjadi `pengaturan`
kunci-nilai JSONB, data lama dimigrasi lalu tabel lebar dihapus.
`log_audit` mencatat perubahan checklist, pengaturan, pegawai, cabang, dan
pembatalan transaksi.

Wilayah satu tabel swa-rujuk `wilayah` berkode Kemendagri dari dataset
EMSIFA v2, seed hanya subpohon Jawa Barat 32 sebanyak 6.612 baris dari
berkas `backend/core/data/wilayah-jawa-barat.json` yang di-embed. Regenerasi:
ambil dataset EMSIFA v2 (jangan campur v1), saring kode berawalan provinsi
terkunci, tulis ulang berkas itu dengan bentuk yang sama. Provinsi terkunci
diturunkan dari alamat cabang pusat, demo Kota Tasikmalaya. Dropdown berhenti
di desa/kelurahan, kampung, RT, RW, jalan, patokan teks bebas.
`alamat_pelanggan` adalah single source of truth alamat pelanggan untuk
semua paket, jadwal menyimpan snapshot asal cabang dan tujuan pelanggan
beserta kode desanya. Migrasi 00008 memindahkan `pelanggan.alamat` lama ke
baris alamat utama lalu menghapus kolom itu, jadi alamat daftar dan detail
selalu diturunkan dari alamat utama aktif. Cabang membawa alamat terstruktur
yang sama.

`riwayat_status_transaksi`, `pesan_whatsapp`, dan `lampiran` bertipe jelas
(pembayaran atau item pakaian, bukan polimorfik bebas) melengkapi pembekuan
skema. Pembayaran menunjuk `lampiran_id`, sesi mencatat nama perangkat, IP,
dan waktu terakhir dipakai. Tabel spekulatif harga layanan cabang dan izin
peran sengaja tidak dibuat, zona antar jemput belum diputuskan.
