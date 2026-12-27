# Kontrak REST API WangiKiloan

Dokumen ini pegangan tim frontend. Daftar endpoint mengikuti Tabel 7.2 SRS
(44 endpoint termasuk `GET /api/config`), ditambah lima endpoint tambahan
yang ditandai jelas di bagian akhir. Semua endpoint berformat JSON, uang
bilangan bulat Rupiah, berat kilogram ketelitian 0,1, waktu RFC3339 zona
WIB, misalnya `2026-12-19T16:41:48+07:00`. Total harga dan sisa tagihan
selalu dihitung server, frontend tidak mengirim total.

## Aturan umum

- Autentikasi: header `Authorization: Bearer <token>` dari login, berlaku
  8 jam. Tanpa token atau token mati dijawab `401`.
- Endpoint fitur yang tidak aktif pada konfigurasi produk tidak terdaftar
  dan dijawab `404`. Frontend memuat `GET /api/config` sekali saat dibuka
  lalu hanya menampilkan menu fitur aktif. Tidak ada menu pengaturan fitur.
- Peran: tanpa fitur Hak Akses semua pegawai yang masuk boleh menjalankan
  fungsi pengelolaan. Dengan fitur itu (P3), fungsi pengelolaan hanya
  Pemilik, pegawai lain dijawab `403`, dan pegawai non-pemilik hanya
  melihat transaksi cabangnya.
- Kode status: `200` dan `201` berhasil, `400` JSON rusak, `401` belum
  masuk, `403` di luar hak, `404` data tidak ditemukan atau fitur nonaktif,
  `422` validasi bisnis. Badan galat selalu `{"pesan": "..."}` berbahasa
  Indonesia, tampilkan apa adanya ke pengguna.
- Daftar dibungkus `{"data": [...]}`. Nama field jawaban Bahasa Indonesia
  camelCase. Field permintaan menerima nama SRS (`customerId`, `items`,
  `serviceId`, `weightKg`) dan padanan Indonesianya (`pelangganId`,
  `detail`, `layananId`, `jumlahKg`).
- Akun demo seed: `kasir` dan `kurir`, kata sandi dari
  `SEED_DEMO_PASSWORD` (bawaan `demo1234`). Akun owner dibaca dari
  `OWNER_USERNAME`/`OWNER_PASSWORD`/`OWNER_NAMA` di `.env` lebih dulu;
  kosong berarti fallback demo `pemilik` dengan kata sandi yang sama.

## Konfigurasi dan autentikasi

### GET /api/config (publik, inti)

```json
{
  "product": "WangiKiloan Dasar",
  "totalFitur": 11,
  "fiturWajib": ["loginPegawai", "pengelolaanDataPelanggan"],
  "fiturOpsional": { "stokBahan": false, "skemaPembayaran": "BAYAR_LUNAS" },
  "skemaPembayaran": "BAYAR_LUNAS",
  "namaGerai": "WangiKiloan",
  "logoGerai": ""
}
```

`namaGerai` dan `logoGerai` dari Pengaturan Gerai untuk halaman login
dan pelacakan, `logoGerai` kosong berarti logo bawaan yang tampil.

### POST /api/auth/login (Login Pegawai)

Permintaan `{"username": "pemilik", "kataSandi": "demo1234"}`. Jawaban
`200` berisi `token`, `kedaluwarsaPada`, dan `pegawai` (`idPegawai`,
`cabangId`, `username`, `nama`, `nomorTelepon`, `jabatan`, `peran`,
`statusAktif`). Kredensial salah atau akun nonaktif dijawab `401`.

### POST /api/auth/logout (Login Pegawai)

Mengakhiri sesi token yang dipakai. Jawaban `{"pesan": "berhasil keluar"}`.

### GET /api/users, POST /api/users, PATCH /api/users/{id} (Login Pegawai, pengelola)

Daftar pegawai berisi `namaCabang` juga. Buat pegawai:
`{"username": "sari", "nama": "Sari", "nomorTelepon": "0812...", "jabatan": "Kasir", "peran": "KASIR", "cabangId": 1, "kataSandi": "rahasia1"}`,
peran salah satu `PEMILIK`, `KASIR`, `KURIR`, kata sandi minimal 6
karakter. PATCH menerima field yang sama sebagian, termasuk `statusAktif`
untuk menonaktifkan dan `kataSandi` untuk reset. Username dobel dijawab
`422`.

## Pelanggan dan layanan

### GET /api/customers?q=... (Pengelolaan Data Pelanggan)

Cari menurut nama atau nomor telepon. Item: `idPelanggan`, `nama`,
`nomorTelepon`, `alamat`, `catatan`, `tanggalDaftar`, `alamatUtama`, dan
`alamatUtamaDetail`. Field `alamat` dan `alamatUtama` diturunkan dari baris
alamat utama aktif di `alamat_pelanggan`, bukan kolom tersendiri di
`pelanggan`.

### POST /api/customers

`{"nama": "Budi Santoso", "nomorTelepon": "081200000001", "alamat": "Jl. Contoh No. 1", "catatan": ""}`.
Field `alamat` teks bebas disimpan sebagai satu baris alamat utama di
`alamat_pelanggan`. Bila Antar Jemput aktif, formulir memakai
`alamatUtama: {"label": "Rumah", "jalan": "alamat lengkap jalan nomor kampung RT RW patokan", "kodePos": "46115", "desaKode": "...", "luarWilayah": false}`. Alamat lengkap pelanggan satu teks di `jalan`, field kampung RT RW patokan lama dikosongkan frontend.
yang disimpan ke baris alamat utama yang sama. Kombinasi nama dan nomor
telepon yang sudah terdaftar dijawab `422`.

### PATCH /api/customers/{id}

Field sama, sebagian saja.

### GET /api/customers/{id}/transactions

Riwayat transaksi pelanggan, bentuk item sama dengan daftar transaksi.

### GET /api/services?aktif=true (Pengelolaan Layanan dan Tarif)

Item: `idLayanan`, `kodeLayanan`, `namaLayanan`, `jenisLayanan`
(`KILOAN`/`SATUAN`), `tarifPerKg`, `tarifPerItem`, `tarif` (yang berlaku
menurut jenis), `durasiJam`, `statusAktif`.

### POST /api/services (pengelola)

`{"namaLayanan": "Cuci Kiloan Reguler", "jenisLayanan": "KILOAN", "tarifPerKg": 7000, "durasiJam": 48}`.
Untuk satuan pakai `tarifPerItem`. `kodeLayanan` boleh dikosongkan, dibuat
dari nama. `tarif` generik juga diterima.

### PATCH /api/services/{id} (pengelola)

Ubah nama, tarif, durasi, `statusAktif`. Tarif baru hanya berlaku untuk
transaksi sesudahnya, transaksi lama mengunci tarif historis.

## Transaksi, nota, pembayaran, status, pengambilan

### GET /api/transactions?status=&q=&tanggal= (Pencatatan Transaksi Kiloan)

Filter `status` (enumerasi status transaksi), `q` nomor nota atau nama
pelanggan, `tanggal` format `yyyy-MM-dd`. Item berisi `idTransaksi`,
`nomorNota`, `idPelanggan`, `namaPelanggan`, `nomorTelepon`,
`tanggalMasuk`, `estimasiSelesai`, `subtotal`, `nilaiDiskon`,
`potonganPoin`, `ongkosAntarJemput`, `totalHarga`, `totalTerbayar`,
`sisaTagihan`, `statusTransaksi`, `statusPembayaran`, `tahapProses`,
`terlambat`, `namaLayanan` (nama layanan transaksi, digabung koma bila
lebih dari satu), `waktuSiapDiambil` bila cucian sudah siap, dan bila
fitur pelacakan aktif `tokenPelacakan` serta `tautanPelacakan`. Daftar
ini cukup untuk tabel Pengambilan tanpa mengambil detail per baris.

### POST /api/transactions

Contoh SRS Bab 7.3, baris kiloan memakai `weightKg`, baris satuan memakai
`quantity`:

```json
{
  "customerId": 12,
  "items": [
    { "serviceId": 1, "weightKg": 3.5 },
    { "serviceId": 4, "quantity": 2 }
  ]
}
```

Jawaban `201`:

```json
{
  "idTransaksi": 105,
  "nomorNota": "20261216-007",
  "tanggalMasuk": "2026-12-16T19:30:00+07:00",
  "estimasiSelesai": "2026-12-18T19:30:00+07:00",
  "totalHarga": 24500,
  "sisaTagihan": 24500,
  "statusTransaksi": "DITERIMA"
}
```

Nomor nota tanggal dan nomor urut harian, pada P3 berawalan kode cabang,
misalnya `PUSAT-20261219-002`. Estimasi selesai dari durasi layanan
terlama. Field opsional sesuai fitur aktif, ditolak `422` bila fiturnya
nonaktif:

- `kodeVoucher`: satu voucher per transaksi, diskon dihitung server.
- `tukarPoin`: jumlah poin ditukar, 1 poin Rp100, paling banyak 50% total.
- `antarJemput`: `{"jenis": "PENGANTARAN", "alamat": "...", "waktuJadwal": "2026-12-22T09:00:00+07:00", "ongkos": 5000, "kurirId": 3}`,
  ongkos ditambahkan ke total.
- `cabangId`: cabang transaksi, bawaan cabang pegawai.

Berat harus lebih dari 0 ketelitian 0,1 kg, jumlah satuan bilangan bulat
positif, layanan nonaktif ditolak, semuanya `422`.

### GET /api/transactions/{id}

Rincian transaksi ditambah `detail` (baris layanan dengan
`tarifSaatTransaksi` dan `subtotal`), `pembayaran`, dan
`prosesPengerjaan` (tahap beserta waktu mulai dan selesai).

### POST /api/transactions/{id}/cancel

`{"alasan": "pelanggan membatalkan"}`. Hanya status `DITERIMA`. Voucher
dan poin yang terpakai dikembalikan, transaksi batal tidak masuk laporan.

### GET /api/transactions/{id}/receipt (Pencetakan Nota)

Data nota rangkap dua: `namaGerai`, `nomorNota`, `tanggalMasuk`,
`namaPelanggan`, `rincian`, `itemPakaian`, `subtotal`, `nilaiDiskon`,
`potonganPoin`, `ongkosAntarJemput`, `totalHarga`, `totalHargaTampil`
(misalnya `Rp24.500`), `sisaTagihan`, `estimasiSelesai`,
`statusPembayaran`, `jumlahRangkap` 2, `salinan`
`["arsip gerai", "pelanggan"]`, `cetakUlang`, `jumlahCetak`. Tambahkan
`?preview=1` untuk pratinjau dialog tanpa mengubah jumlah cetak. Tanpa
parameter itu panggilan mencatat satu cetakan, panggilan pertama
`cetakUlang: false`, berikutnya `true`, jadi frontend memanggil bentuk
tanpa parameter tepat saat mencetak.

### POST /api/transactions/{id}/payments (Pembayaran Tunai dan fitur pembayaran)

```json
{ "metode": "TUNAI", "jumlahBayar": 24500, "uangDiterima": 50000 }
```

Jawaban `201` berisi `idPembayaran`, `jumlahBayar`, `uangDiterima`,
`kembalian` 25500, `totalTerbayar`, `sisaTagihan`, `statusPembayaran`.
Aturan mengikuti konfigurasi:

- Metode `TUNAI` selalu aktif. `TRANSFER` dan `QRIS` hanya bila fiturnya
  aktif, selain itu `422`. Transfer wajib `namaPengirim` dan
  `bankPengirim`, dicatat sesudah pegawai memverifikasi bukti manual,
  tidak ada payment gateway.
- Skema produk `BAYAR_LUNAS`: pembayaran harus menutup seluruh sisa
  tagihan, `jumlahBayar` boleh dikosongkan.
- Skema `DP_DAN_PELUNASAN`: DP sebagian harus lebih dari 0 dan kurang
  dari sisa tagihan. Pelanggan yang belum pernah membayar tetap boleh
  melunasi penuh sekali bayar menutup seluruh sisa, misalnya saat
  pengambilan, dengan skema bawaan produk atau `skema: "BAYAR_LUNAS"`.
  Pelunasan berikutnya menutup sisa.
- Metode `SALDO` (fitur paket langganan): potong saldo rupiah pelanggan,
  atau kuota kg bila paketnya kuota dan jumlah menutup sisa tagihan.
  `saldoId` boleh menunjuk saldo tertentu. Sisa sesudah potong saldo boleh
  dibayar metode lain.

### PATCH /api/transactions/{id}/status (Status Proses Cucian)

Memajukan tahap satu langkah berurutan `PENCUCIAN`, `PENGERINGAN`,
`PENYETRIKAAN`, `SELESAI`. Badan boleh kosong atau `{"tahap": "PENGERINGAN"}`
untuk memastikan tujuan, tahap loncat dijawab `422`. Layanan setrika saja
mulai langsung di `PENYETRIKAAN`. Tahap `SELESAI` mengubah status menjadi
`SIAP_DIAMBIL`. Jawaban transaksi terbaru.

### POST /api/transactions/{id}/pickup (Pencatatan Pengambilan)

Hanya status `SIAP_DIAMBIL` dan sudah lunas. Belum lunas dijawab `422`
dengan pesan persis `Tagihan belum lunas`. Di produk Hak Akses endpoint
ini menegakkan izin ubah menu Pengambilan dan batas cabang pegawai,
transaksi cabang lain dijawab `403`.

### GET /api/reports/daily?tanggal=2026-12-19 (Laporan Harian Sederhana, pengelola)

Berisi `tanggal`, `jumlahTransaksi`, `totalKg`, `pendapatan` (pembayaran
diterima hari itu), `pendapatanTampil`, `pendapatanPerLayanan`,
`siapBelumDiambil`. Transaksi dibatalkan tidak dihitung.

## Fitur Standar dan Lengkap

Semua endpoint bagian ini dijawab `404` bila fiturnya tidak aktif.

### POST /api/transactions/{id}/items (Pencatatan Item Pakaian)

`{"items": [{"namaItem": "Kemeja", "jumlah": 4, "keterangan": "satu kancing lepas"}]}`.
Ringkasan item ikut tampil di nota.

### GET /api/tracking/{token} (Tautan Pelacakan Pelanggan, publik)

Tanpa login, token acak 128 bit dari field `tokenPelacakan` transaksi.
Jawaban berisi `namaGerai`, `logoGerai`, `namaCabang`, `nomorNota`,
`statusTransaksi`,
`tahapProses` bila proses sudah dimulai, `estimasiSelesai`,
`statusPembayaran`, dan `sisaTagihan`, tanpa nama, nomor telepon, atau
alamat pelanggan. Halaman publiknya `/lacak/{token}`.

### POST /api/notifications/whatsapp/prepare (Notifikasi WhatsApp)

`{"transaksiId": 105}`. Sistem menyiapkan draf pesan dari templat gerai
dan mencatat waktu kirim, pegawai mengirim satu klik lewat `tautanKirim`
(`https://wa.me/62...?text=...`). Tidak ada kirim otomatis dan tidak ada
kredensial WhatsApp di server. Jawaban berisi `namaPelanggan`,
`nomorTelepon`, `nomorNota`, `sisaTagihan`, `tautanPelacakan`, `pesan`,
`tautanKirim`, `waktuKirim`. Secara bawaan `tautanPelacakan` adalah
URL absolut domain frontend pemanggil (proxy meneruskan `Origin` dan
`X-Forwarded-Host`; cadangan `PUBLIC_APP_URL`) dan disertakan di
`pesan`, ditambahkan di akhir bila templat gerai tidak memuat penanda
`{tautanPelacakan}`. Menu Pengingat Pelanggan mengirim
`sertakanTautanPelacakan: false`, sehingga draf dan riwayatnya bersih
dari URL pelacakan dan `tautanPelacakan` kosong.

### GET /api/reminders?batasHari=3 (Pengingat Pelanggan)

Daftar transaksi `SIAP_DIAMBIL` yang belum diambil melewati batas hari,
bawaan dari pengaturan gerai (3 hari). Item berisi `hariMenunggu` dan
`sudahDiingatkanHariIni`. Pengiriman pengingat memakai endpoint WhatsApp
di atas, paling banyak sekali per hari per transaksi menurut penanda itu.

### POST /api/subscriptions/topup (Paket Langganan dan Saldo Pelanggan)

Beli paket yang sudah ada: `{"customerId": 12, "packageId": 1}`. Atau
definisikan paket baru sekalian:
`{"customerId": 12, "paket": {"namaPaket": "Paket Hemat Saldo", "hargaPaket": 60000, "nilaiSaldo": 70000, "kuotaKg": 0, "masaBerlakuHari": 30}}`.
Jawaban `201` berisi `idSaldo`, `paket`, `sisaSaldo`, `sisaKuotaKg`,
`tanggalMulai`, `tanggalBerakhir`. Setiap pembelian dan pemotongan
tercatat di mutasi saldo.

### GET /api/promotions (Promo dan Voucher, pengelola)

Daftar promo (`namaPromo`, `jenisDiskon` `PERSEN`/`NOMINAL`, `nilaiDiskon`,
masa berlaku, `batasPemakaian`, `minimalTransaksi`, `jumlahTerpakai`) dan
daftar `voucher` (`kodeVoucher`, `statusPakai`).

### POST /api/promotions (pengelola)

`{"namaPromo": "Promo Hemat 10 Persen", "jenisDiskon": "PERSEN", "nilaiDiskon": 10, "tanggalMulai": "2026-12-19", "tanggalBerakhir": "2027-12-19", "batasPemakaian": 100, "minimalTransaksi": 20000, "kodeVoucher": "HEMAT10"}`.
`kodeVouchers` menerima banyak kode sekaligus.

### POST /api/promotions/validate

`{"kodeVoucher": "HEMAT10", "subtotal": 30000}` dijawab `200`
`{"valid": true, "alasan": "", "nilaiDiskon": 3000, "totalSetelahDiskon": 27000}`.
Kode tidak dikenal, kedaluwarsa, habis kuota, atau di bawah minimal
dijawab `valid: false` beserta `alasan`, bukan galat HTTP. Penerapan
sebenarnya lewat field `kodeVoucher` saat membuat transaksi.

### GET /api/loyalty/{customerId} (Program Loyalitas)

`saldoPoin`, `nilaiTukar`, dan `riwayat` perolehan serta penukaran. Poin
bertambah otomatis 1 poin per Rp10.000 saat tagihan lunas.

### POST /api/loyalty/redeem

`{"customerId": 12, "transactionId": 105, "points": 25}` menukar poin
menjadi potongan pada transaksi belum lunas yang belum memakai potongan
poin, 1 poin Rp100, paling banyak 50% total. Penukaran juga bisa saat
membuat transaksi lewat field `tukarPoin`.

### POST /api/transactions/{id}/delivery (Antar Jemput)

`{"jenis": "PENJEMPUTAN", "alamat": "...", "waktuJadwal": "2026-12-20T09:00:00+07:00", "ongkos": 5000, "kurirId": 3}`.
Ongkos ditambahkan ke total transaksi yang belum lunas.

### PATCH /api/transactions/{id}/delivery/status

`{"statusJadwal": "DALAM_PERJALANAN"}`, pilihan `TERJADWAL`,
`DALAM_PERJALANAN`, `SELESAI`, `DIBATALKAN`. Tanpa `jadwalId` yang
diperbarui jadwal terakhir. Jawaban menyertakan draf `whatsapp` siap
kirim untuk pelanggan.

### GET /api/branches, POST /api/branches, PATCH /api/branches/{id} (Banyak Cabang, pengelola)

Cabang berisi `idCabang`, `kodeCabang`, `namaCabang`, `alamat`,
`nomorTelepon`, `statusAktif`. Kode cabang masuk awalan nomor nota.

### POST /api/attendance (Absensi dan Komisi Pegawai)

`{"jenis": "MASUK"}` atau `{"jenis": "PULANG"}` untuk diri sendiri, satu
catatan per hari. Pemilik boleh mencatat pegawai lain dengan `pegawaiId`.

### PATCH /api/attendance/{id} (pengelola)

Koreksi `tanggal`, `jamMasuk`, `jamKeluar` format `HH:MM:SS`.

### GET /api/commissions?periode=2026-12 (pengelola)

Rekap per pegawai: `hariHadir`, `jumlahTransaksi`, `totalTransaksi`,
`komisiPersen`, `totalKomisi`. Komisi persentase dari total transaksi
yang ditangani, persennya dari pengaturan gerai.

### GET /api/inventory (Stok Bahan)

Item `namaBahan`, `satuan`, `jumlahStok`, `batasMinimum`,
`perluIsiUlang` (stok sama dengan atau di bawah batas), `namaCabang`.

### POST /api/inventory/movements

`{"namaBahan": "Deterjen Cair", "satuan": "liter", "jenis": "KELUAR", "jumlah": 1, "keterangan": "pemakaian hari ini"}`.
Bahan baru dibuat otomatis dari nama dan satuan, atau tunjuk `bahanId`.
Stok keluar melebihi persediaan dijawab `422`, stok tidak pernah negatif.
`batasMinimum` dan `cabangId` boleh disertakan.

### GET /api/reports/analytics?dari=2026-11-20&sampai=2026-12-19&cabangId= (Laporan Bisnis Lanjutan, pengelola)

Berisi `pendapatan`, `jumlahTransaksi`, `totalKg`, `layananTerlaris`,
`perCabang`, dan `langganan` (`pelangganBerlangganan`, `saldoBeredar`,
`pemakaianSaldo`). Rentang bawaan 30 hari terakhir.

### GET /api/settings/payment (Pembayaran QRIS atau Transfer)

`namaGerai`, `namaBank`, `nomorRekening`, `atasNamaRekening`,
`gambarQris` (URL atau data URL gambar QRIS statis), `templatWhatsapp`,
`batasHariPengingat`, `komisiPersen`. Templat memakai penanda `{nama}`,
`{nomorNota}`, `{sisaTagihan}`, `{tautanPelacakan}`, `{status}`.

### PATCH /api/settings/payment (pengelola)

Field sama, sebagian saja. Layar ini tidak memuat pengaturan fitur,
karena fitur dipilih lewat berkas konfigurasi produk.

## Endpoint tambahan di luar Tabel 7.2

Lima endpoint ini tidak ada di SRS, ditambahkan karena layar frontend
membutuhkannya. Tandai sebagai tambahan saat presentasi bila ditanya.

- `GET /api/auth/me` profil pegawai yang sedang masuk.
- `GET /api/subscriptions/packages` daftar paket langganan.
- `POST /api/subscriptions/packages` (pengelola) definisi paket baru,
  badan sama dengan field `paket` pada topup.
- `GET /api/subscriptions/{customerId}` saldo, kuota, dan mutasi pelanggan.
- `GET /healthz` pemeriksaan kesehatan server dan basis data.

## Pembaruan modular 2026-12-19: menu, peran, pengaturan, wilayah

Endpoint di bagian ini tambahan di luar Tabel 7.2 SRS, kecuali alias
settings/payment yang sudah ada. Menu frontend WAJIB dirender dari
`GET /api/menu`, bukan hardcode.

### Perubahan kontrak endpoint lama

- `POST /api/auth/login` menerima `perangkat` opsional. Respons `pegawai`
  kini membawa `peran` (peran utama, kompatibilitas) dan `daftarPeran`
  (semua peran dari `peran_pegawai`). Peran login hanya `PEMILIK`,
  `ADMIN_CABANG`, `KASIR`; kurir bukan peran login.
- `GET /api/auth/me`, `GET/POST/PATCH /api/users`: sama, `daftarPeran`
  ditambahkan. Buat dan ubah pegawai menerima `daftarPeran` array, field
  lama `peran` tunggal tetap diterima.
- `GET/POST/PATCH /api/branches`: membawa alamat terstruktur `desaKode`,
  `wilayah`, `kampung`, `rt`, `rw`, `patokan`, `kodePos`, `tautanPeta`.
  Desa divalidasi satu provinsi dengan cabang pusat.
- `POST /api/transactions` bagian `antarJemput` dan
  `POST /api/transactions/:id/delivery` menerima `alamatId` opsional;
  jadwal menyimpan snapshot asal cabang dan tujuan pelanggan.
- `POST /api/transactions/:id/payments` menerima `lampiranId` opsional dan
  respons pembayaran membawa `lampiranId` (null bila tidak ada).
- `GET /api/transactions/:id` membawa `riwayatStatus` dan pembayaran
  membawa `lampiranId`.
- `POST /api/notifications/whatsapp/prepare` respons membawa `idPesan`.
- `GET/PATCH /api/settings/payment` tetap jalan sebagai alias di atas tabel
  pengaturan kunci-nilai, ubah kini hanya pemilik.

### GET /api/menu

Menu aktif tersaring fitur paket dan, di paket Lengkap, peran_menu pegawai.
Item: `kode`, `label`, `ikon` (nama ikon, frontend memetakan), `path`,
`urutan`, `kodeFitur`, `indukKode`, `induk`, `izin` {bisaBuat, bisaBaca,
bisaUbah, bisaHapus}. Pemilik selalu semua menu daun CRUD penuh.

Menu berkelompok dropdown: daun datar Transaksi, Pengambilan, Pelanggan,
Layanan dan Tarif, lalu induk Operasional, Promosi dan Langganan,
Pengelolaan, Laporan, Pengaturan. Item `induk: true` adalah pengelompok,
bukan halaman, `path` kosong, tampil hanya bila ada anaknya yang lolos
gating paket dan peran, dan tidak masuk checklist peran menu. Anak adalah
menu daun biasa dengan `indukKode` menunjuk induknya dan izin CRUD sendiri.

### Checklist peran menu, hanya owner

- `GET /api/role-menus` daftar peran beserta menu daun paket aktif dan izin CRUD, induk pengelompok tidak ikut;
  baris PEMILIK `terkunci: true`.
- `PUT /api/role-menus/:peran` badan `{"menu":[{"kode":"cabang","bisaBuat":false,"bisaBaca":true,"bisaUbah":false,"bisaHapus":false}]}`.
  Mengubah PEMILIK dijawab 422. Menu fitur nonaktif tidak bisa diberikan.
- `POST /api/role-menus/:peran/reset` kembalikan bawaan peran itu.

### Pengaturan kunci-nilai

- `GET /api/pengaturan` deklarasi modul aktif saja: `kunci`, `label`,
  `tipe` (teks, teks-panjang, angka, gambar), `grup`, `nilai`, `bawaan`.
  Di P1 kunci transfer, QRIS, WhatsApp, pengingat, komisi tidak muncul.
- `PUT /api/pengaturan/:kunci` hanya pemilik, badan `{"nilai": ...}`.
  Kunci tak terdeklarasi atau modul nonaktif dijawab 422. Pengaturan tidak
  bisa menghidupkan fitur.

### Wilayah dan alamat pelanggan

- `GET /api/wilayah?induk=32.78` anak satu tingkat, tanpa induk berarti
  kabupaten/kota provinsi terkunci. Respons membawa `provinsiKode` dan `provinsiNama`.
- `GET /api/wilayah/cari?q=cihideung` cari kecamatan dan desa dalam
  provinsi terkunci, minimal 3 huruf, maksimal 20.
- CRUD `/api/customers/:id/addresses` hanya hidup bila Antar Jemput aktif.
  Badan: `label`, `jalan`, `kampung`, `rt`, `rw`, `patokan`, `kodePos`,
  `desaKode`, `luarWilayah`, `tautanPeta`, `utama`. Dropdown berhenti di
  desa, di bawahnya teks bebas. Desa luar provinsi terkunci dijawab 422,
  alamat bebas tanpa desa wajib `luarWilayah: true`. Respons membawa
  `wilayah` dan `teksLengkap`.

### Riwayat, pesan, lampiran, audit

- `GET /api/transactions/:id/status-history` riwayat status beserta
  pegawai, menegakkan izin baca menu Pengambilan dan batas cabang.
- `GET /api/notifications/whatsapp` daftar pesan tercatat, status DRAF atau
  TERKIRIM, hanya bila fitur WhatsApp aktif.
- `POST /api/attachments` badan JSON `jenis` (BUKTI_BAYAR wajib
  `pembayaranId`, FOTO_ITEM wajib `itemPakaianId`, GAMBAR_QRIS, LOGO_GERAI),
  `namaBerkas`, `dataUrl` gambar PNG/JPEG/WebP maksimal 2 MB. Bukti bayar
  otomatis terhubung ke pembayaran. `GET /api/attachments/:id` mengambilnya.
- `GET /api/audit-logs` hanya pemilik, 100 perubahan terakhir.

## Kelengkapan backend audit desain 2026-12-20

Bagian ini tambahan di luar Tabel 7.2 agar halaman frontend tidak
terhalang endpoint daftar dan agregasi. Semua daftar mengikuti gating
fitur paket dan, di P3, izin menu serta batas cabang pegawai.

- `GET /api/transactions` membawa `cabangId`, `namaCabang`, `totalKg`,
  `totalItem`, `prosesPengerjaan`, dan `ringkasanStatus`; filter
  `cabangId`, `statusPembayaran`, `tanggalPengambilan`, pencarian `q`
  mencakup nomor telepon.
- `GET /api/customers` membawa `alamatUtama`, `alamatUtamaDetail`,
  `namaPaketAktif`,
  `sisaSaldo`, `sisaKuotaKg`, `saldoPoin`, dan `jumlahPesanan`.
- `GET /api/reports/daily?tanggal=&cabangId=` membawa `totalItem`,
  `namaCabang`, `totalPiutang`, `piutangDp`, `piutangBelumDibayar`,
  `rincianPiutang`, `pendapatanPerMetode`, dan `transaksi` berberat item.
  Ekspor nyata `GET /api/reports/daily/export?format=pdf|xlsx`.
- `GET /api/deliveries` filter `q`, `jenis`, `status`, `tanggal`,
  `cabangId`, respons `data` dan `ringkasan`; `GET/PATCH
  /api/deliveries/{id}` detail dan sunting jadwal, pembatalan
  mengembalikan ongkos dari total transaksi.
- `GET /api/attendance?tanggal=&cabangId=` semua pegawai aktif beserta
  status turunan dan ringkasan; koreksi menerima `catatan`.
  `GET /api/commissions` membawa `totalKomisi` dan `ringkasan`.
- `GET /api/subscriptions?q=&status=` daftar saldo semua pelanggan dan
  ringkasan; `PATCH /api/subscriptions/packages/{id}` aktif nonaktif dan
  sunting definisi; topup menerima `metodePembayaran`, `jumlahBayar`,
  `namaPengirim`, `bankPengirim` dan mencatatnya di mutasi saldo.
- `GET /api/promotions` membawa agregasi, field voucher lengkap, filter
  pencarian status; `PATCH /api/promotions/{id}`,
  `POST /api/promotions/{id}/vouchers`,
  `PATCH /api/promotions/vouchers/{voucherId}` untuk aktif nonaktif.
- `GET /api/loyalty` daftar poin semua pelanggan dan ringkasan;
  `GET /api/loyalty/history` riwayat global.
- `POST /api/inventory`, `PATCH /api/inventory/{id}`,
  `GET /api/inventory/movements` dan
  `GET /api/inventory/{id}/movements` riwayat mutasi beserta pegawai.
- `GET /api/reminders` membawa tagihan, status bayar, sisa, dan ringkasan;
  riwayat WhatsApp membawa nama relasi dan filter jenis;
  `POST /api/notifications/whatsapp/{id}/sent` menandai terkirim; badan
  opsional `{"isi": "..."}` menyimpan isi suntingan pegawai ke catatan
  pesan dan pengingat. `GET /api/deliveries/couriers` daftar kurir aktif
  (id, nama, jabatan) untuk formulir antar jemput dan transaksi, boleh
  dibaca peran yang punya menu Antar Jemput atau Transaksi sehingga kasir
  tidak perlu izin menu Pegawai.
- `GET /api/reports/analytics` membawa rata-rata, pelanggan baru,
  `deretHarian`, pendapatan per metode, berat item layanan, promo voucher
  dan poin terpakai; ekspor `GET /api/reports/analytics/export?format=pdf|xlsx`.
- Cabang membawa `cabangPusat` dan `jumlahPegawai`;
  `POST /api/branches/{id}/center` menjadikan pusat, satu pusat saja.
- Pengaturan membawa `gerai.logo`; unggah lampiran `LOGO_GERAI` dan
  `GAMBAR_QRIS` menyatu memperbarui pengaturan. Data cetak QRIS di
  `GET /api/settings/qris-print`; pelanggan memindai cetakan di meja,
  sistem hanya mencatat metode dan verifikasi bukti manual.
- `GET /api/audit-logs` filter `q`, `pegawaiId`, `aksi`, `entitas`,
  `dari`, `sampai`, `limit`, `offset`, membawa ringkasan dan
  `ringkasanPerubahan`; login dan aksi bisnis penting dicatat.
- Migrasi aditif `00007` menambah `cabang.pusat`, `absensi.catatan`,
  `voucher.aktif`, dan kolom pembayaran pada `mutasi_saldo`.
