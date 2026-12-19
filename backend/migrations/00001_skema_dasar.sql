-- Skema dasar WangiKiloan mengikuti 23 kelas Bab 3 SRS.
-- Satu skema untuk semua paket, perbedaan paket diatur konfigurasi produk
-- di lapisan aplikasi, bukan di basis data.
-- Uang disimpan sebagai BIGINT rupiah, berat sebagai NUMERIC kilogram.

-- +goose Up

CREATE TABLE cabang (
    id BIGSERIAL PRIMARY KEY,
    kode_cabang TEXT NOT NULL UNIQUE,
    nama_cabang TEXT NOT NULL,
    alamat TEXT NOT NULL DEFAULT '',
    nomor_telepon TEXT NOT NULL DEFAULT '',
    aktif BOOLEAN NOT NULL DEFAULT true,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Kelas Pegawai dan Pemilik Bab 3. Pemilik adalah pegawai berperan PEMILIK
-- pada produk dengan fitur Hak Akses Pemilik dan Pegawai.
CREATE TABLE pegawai (
    id BIGSERIAL PRIMARY KEY,
    cabang_id BIGINT REFERENCES cabang (id),
    username TEXT NOT NULL UNIQUE,
    nama TEXT NOT NULL,
    nomor_telepon TEXT NOT NULL DEFAULT '',
    jabatan TEXT NOT NULL DEFAULT '',
    peran TEXT NOT NULL DEFAULT 'KASIR'
        CHECK (peran IN ('PEMILIK', 'KASIR', 'KURIR')),
    kata_sandi_hash TEXT NOT NULL,
    status_aktif BOOLEAN NOT NULL DEFAULT true,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tabel teknis untuk token sesi login pegawai.
CREATE TABLE sesi_pegawai (
    id BIGSERIAL PRIMARY KEY,
    pegawai_id BIGINT NOT NULL REFERENCES pegawai (id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    kedaluwarsa_pada TIMESTAMPTZ NOT NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sesi_pegawai_pegawai ON sesi_pegawai (pegawai_id);

CREATE TABLE pelanggan (
    id BIGSERIAL PRIMARY KEY,
    nama TEXT NOT NULL,
    nomor_telepon TEXT NOT NULL,
    alamat TEXT NOT NULL DEFAULT '',
    catatan TEXT NOT NULL DEFAULT '',
    tanggal_daftar DATE NOT NULL DEFAULT CURRENT_DATE,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (nama, nomor_telepon)
);
CREATE INDEX idx_pelanggan_telepon ON pelanggan (nomor_telepon);

CREATE TABLE layanan (
    id BIGSERIAL PRIMARY KEY,
    kode_layanan TEXT NOT NULL UNIQUE,
    nama_layanan TEXT NOT NULL,
    jenis_layanan TEXT NOT NULL CHECK (jenis_layanan IN ('KILOAN', 'SATUAN')),
    tarif_per_kg BIGINT NOT NULL DEFAULT 0 CHECK (tarif_per_kg >= 0),
    tarif_per_item BIGINT NOT NULL DEFAULT 0 CHECK (tarif_per_item >= 0),
    durasi_jam INT NOT NULL CHECK (durasi_jam > 0),
    status_aktif BOOLEAN NOT NULL DEFAULT true,
    CHECK (
        (jenis_layanan = 'KILOAN' AND tarif_per_kg > 0)
        OR (jenis_layanan = 'SATUAN' AND tarif_per_item > 0)
    )
);

CREATE TABLE promo (
    id BIGSERIAL PRIMARY KEY,
    nama_promo TEXT NOT NULL,
    jenis_diskon TEXT NOT NULL CHECK (jenis_diskon IN ('PERSEN', 'NOMINAL')),
    nilai_diskon BIGINT NOT NULL CHECK (nilai_diskon > 0),
    tanggal_mulai DATE NOT NULL,
    tanggal_berakhir DATE NOT NULL,
    batas_pemakaian INT CHECK (batas_pemakaian IS NULL OR batas_pemakaian > 0),
    minimal_transaksi BIGINT NOT NULL DEFAULT 0 CHECK (minimal_transaksi >= 0),
    aktif BOOLEAN NOT NULL DEFAULT true,
    CHECK (tanggal_berakhir >= tanggal_mulai)
);

CREATE TABLE voucher (
    id BIGSERIAL PRIMARY KEY,
    promo_id BIGINT NOT NULL REFERENCES promo (id),
    kode_voucher TEXT NOT NULL UNIQUE,
    status_pakai BOOLEAN NOT NULL DEFAULT false,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE paket_langganan (
    id BIGSERIAL PRIMARY KEY,
    nama_paket TEXT NOT NULL,
    harga_paket BIGINT NOT NULL CHECK (harga_paket > 0),
    nilai_saldo BIGINT NOT NULL DEFAULT 0 CHECK (nilai_saldo >= 0),
    kuota_kg NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (kuota_kg >= 0),
    masa_berlaku_hari INT NOT NULL CHECK (masa_berlaku_hari > 0),
    aktif BOOLEAN NOT NULL DEFAULT true,
    CHECK (nilai_saldo > 0 OR kuota_kg > 0)
);

CREATE TABLE saldo_pelanggan (
    id BIGSERIAL PRIMARY KEY,
    pelanggan_id BIGINT NOT NULL REFERENCES pelanggan (id),
    paket_langganan_id BIGINT NOT NULL REFERENCES paket_langganan (id),
    sisa_kuota_kg NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (sisa_kuota_kg >= 0),
    sisa_saldo BIGINT NOT NULL DEFAULT 0 CHECK (sisa_saldo >= 0),
    tanggal_mulai DATE NOT NULL DEFAULT CURRENT_DATE,
    tanggal_berakhir DATE NOT NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (tanggal_berakhir >= tanggal_mulai)
);
CREATE INDEX idx_saldo_pelanggan_pelanggan ON saldo_pelanggan (pelanggan_id);

-- Riwayat mutasi saldo dan kuota pelanggan.
CREATE TABLE mutasi_saldo (
    id BIGSERIAL PRIMARY KEY,
    saldo_pelanggan_id BIGINT NOT NULL REFERENCES saldo_pelanggan (id),
    jenis TEXT NOT NULL CHECK (jenis IN ('PEMBELIAN', 'PEMOTONGAN', 'PENYESUAIAN')),
    perubahan_saldo BIGINT NOT NULL DEFAULT 0,
    perubahan_kuota_kg NUMERIC(10, 2) NOT NULL DEFAULT 0,
    keterangan TEXT NOT NULL DEFAULT '',
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_mutasi_saldo_saldo ON mutasi_saldo (saldo_pelanggan_id);

CREATE TABLE transaksi (
    id BIGSERIAL PRIMARY KEY,
    nomor_nota TEXT NOT NULL UNIQUE,
    pelanggan_id BIGINT NOT NULL REFERENCES pelanggan (id),
    pegawai_id BIGINT NOT NULL REFERENCES pegawai (id),
    cabang_id BIGINT REFERENCES cabang (id),
    voucher_id BIGINT UNIQUE REFERENCES voucher (id),
    tanggal_masuk TIMESTAMPTZ NOT NULL DEFAULT now(),
    estimasi_selesai TIMESTAMPTZ NOT NULL,
    subtotal BIGINT NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    nilai_diskon BIGINT NOT NULL DEFAULT 0 CHECK (nilai_diskon >= 0),
    potongan_poin BIGINT NOT NULL DEFAULT 0 CHECK (potongan_poin >= 0),
    ongkos_antar_jemput BIGINT NOT NULL DEFAULT 0 CHECK (ongkos_antar_jemput >= 0),
    total_harga BIGINT NOT NULL DEFAULT 0 CHECK (total_harga >= 0),
    status_transaksi TEXT NOT NULL DEFAULT 'DITERIMA'
        CHECK (status_transaksi IN ('DITERIMA', 'DIPROSES', 'SIAP_DIAMBIL', 'SUDAH_DIAMBIL', 'DIBATALKAN')),
    status_pembayaran TEXT NOT NULL DEFAULT 'BELUM_LUNAS'
        CHECK (status_pembayaran IN ('BELUM_LUNAS', 'DP', 'LUNAS')),
    alasan_pembatalan TEXT NOT NULL DEFAULT '',
    waktu_pengambilan TIMESTAMPTZ,
    token_pelacakan TEXT UNIQUE,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_transaksi_pelanggan ON transaksi (pelanggan_id);
CREATE INDEX idx_transaksi_status ON transaksi (status_transaksi);
CREATE INDEX idx_transaksi_tanggal_masuk ON transaksi (tanggal_masuk);
CREATE INDEX idx_transaksi_cabang ON transaksi (cabang_id);

CREATE TABLE detail_transaksi (
    id BIGSERIAL PRIMARY KEY,
    transaksi_id BIGINT NOT NULL REFERENCES transaksi (id) ON DELETE CASCADE,
    layanan_id BIGINT NOT NULL REFERENCES layanan (id),
    jumlah_kg NUMERIC(10, 2) CHECK (jumlah_kg IS NULL OR jumlah_kg > 0),
    jumlah_item INT CHECK (jumlah_item IS NULL OR jumlah_item > 0),
    tarif_saat_transaksi BIGINT NOT NULL CHECK (tarif_saat_transaksi > 0),
    subtotal BIGINT NOT NULL CHECK (subtotal > 0),
    CHECK (jumlah_kg IS NOT NULL OR jumlah_item IS NOT NULL)
);
CREATE INDEX idx_detail_transaksi_transaksi ON detail_transaksi (transaksi_id);

CREATE TABLE proses_pengerjaan (
    id BIGSERIAL PRIMARY KEY,
    transaksi_id BIGINT NOT NULL REFERENCES transaksi (id) ON DELETE CASCADE,
    tahap TEXT NOT NULL
        CHECK (tahap IN ('PENCUCIAN', 'PENGERINGAN', 'PENYETRIKAAN', 'SELESAI')),
    waktu_mulai TIMESTAMPTZ NOT NULL DEFAULT now(),
    waktu_selesai TIMESTAMPTZ,
    CHECK (waktu_selesai IS NULL OR waktu_selesai >= waktu_mulai),
    UNIQUE (transaksi_id, tahap)
);
CREATE INDEX idx_proses_transaksi ON proses_pengerjaan (transaksi_id);

CREATE TABLE pembayaran (
    id BIGSERIAL PRIMARY KEY,
    transaksi_id BIGINT NOT NULL REFERENCES transaksi (id),
    pegawai_id BIGINT NOT NULL REFERENCES pegawai (id),
    saldo_pelanggan_id BIGINT REFERENCES saldo_pelanggan (id),
    tanggal_bayar TIMESTAMPTZ NOT NULL DEFAULT now(),
    jumlah_bayar BIGINT NOT NULL CHECK (jumlah_bayar > 0),
    uang_diterima BIGINT CHECK (uang_diterima IS NULL OR uang_diterima >= 0),
    kembalian BIGINT CHECK (kembalian IS NULL OR kembalian >= 0),
    nama_pengirim TEXT NOT NULL DEFAULT '',
    bank_pengirim TEXT NOT NULL DEFAULT '',
    metode TEXT NOT NULL CHECK (metode IN ('TUNAI', 'TRANSFER', 'QRIS', 'SALDO')),
    skema TEXT NOT NULL CHECK (skema IN ('BAYAR_LUNAS', 'DP_DAN_PELUNASAN', 'POTONG_SALDO')),
    status_pembayaran TEXT NOT NULL
        CHECK (status_pembayaran IN ('BELUM_LUNAS', 'DP', 'LUNAS')),
    CHECK (metode <> 'SALDO' OR saldo_pelanggan_id IS NOT NULL)
);
CREATE INDEX idx_pembayaran_transaksi ON pembayaran (transaksi_id);

CREATE TABLE nota (
    id BIGSERIAL PRIMARY KEY,
    transaksi_id BIGINT NOT NULL UNIQUE REFERENCES transaksi (id),
    tanggal_cetak TIMESTAMPTZ,
    jumlah_rangkap INT NOT NULL DEFAULT 2 CHECK (jumlah_rangkap > 0)
);

CREATE TABLE item_pakaian (
    id BIGSERIAL PRIMARY KEY,
    transaksi_id BIGINT NOT NULL REFERENCES transaksi (id) ON DELETE CASCADE,
    nama_item TEXT NOT NULL,
    jumlah INT NOT NULL CHECK (jumlah > 0),
    keterangan TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_item_pakaian_transaksi ON item_pakaian (transaksi_id);

-- Kelas Kurir Bab 3 diwakili pegawai berperan KURIR.
CREATE TABLE jadwal_antar_jemput (
    id BIGSERIAL PRIMARY KEY,
    transaksi_id BIGINT NOT NULL REFERENCES transaksi (id),
    kurir_id BIGINT REFERENCES pegawai (id),
    jenis TEXT NOT NULL CHECK (jenis IN ('PENJEMPUTAN', 'PENGANTARAN')),
    alamat TEXT NOT NULL DEFAULT '',
    waktu_jadwal TIMESTAMPTZ NOT NULL,
    ongkos BIGINT NOT NULL DEFAULT 0 CHECK (ongkos >= 0),
    status_jadwal TEXT NOT NULL DEFAULT 'TERJADWAL'
        CHECK (status_jadwal IN ('TERJADWAL', 'DALAM_PERJALANAN', 'SELESAI', 'DIBATALKAN'))
);
CREATE INDEX idx_jadwal_transaksi ON jadwal_antar_jemput (transaksi_id);
CREATE INDEX idx_jadwal_waktu ON jadwal_antar_jemput (waktu_jadwal);

CREATE TABLE stok_bahan (
    id BIGSERIAL PRIMARY KEY,
    cabang_id BIGINT REFERENCES cabang (id),
    nama_bahan TEXT NOT NULL,
    satuan TEXT NOT NULL,
    jumlah_stok NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (jumlah_stok >= 0),
    batas_minimum NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (batas_minimum >= 0),
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (cabang_id, nama_bahan)
);

CREATE TABLE absensi (
    id BIGSERIAL PRIMARY KEY,
    pegawai_id BIGINT NOT NULL REFERENCES pegawai (id),
    tanggal DATE NOT NULL,
    jam_masuk TIME,
    jam_keluar TIME,
    UNIQUE (pegawai_id, tanggal),
    CHECK (jam_keluar IS NULL OR jam_masuk IS NULL OR jam_keluar >= jam_masuk)
);

CREATE TABLE komisi_pegawai (
    id BIGSERIAL PRIMARY KEY,
    pegawai_id BIGINT NOT NULL REFERENCES pegawai (id),
    jenis_aturan TEXT NOT NULL,
    nilai_aturan BIGINT NOT NULL CHECK (nilai_aturan >= 0),
    periode TEXT NOT NULL,
    total_komisi BIGINT NOT NULL DEFAULT 0 CHECK (total_komisi >= 0),
    UNIQUE (pegawai_id, periode, jenis_aturan)
);

CREATE TABLE poin_loyalitas (
    id BIGSERIAL PRIMARY KEY,
    pelanggan_id BIGINT NOT NULL REFERENCES pelanggan (id),
    transaksi_id BIGINT REFERENCES transaksi (id),
    jenis TEXT NOT NULL DEFAULT 'PEROLEHAN'
        CHECK (jenis IN ('PEROLEHAN', 'PENUKARAN')),
    jumlah_poin INT NOT NULL CHECK (jumlah_poin > 0),
    tanggal_perolehan DATE NOT NULL DEFAULT CURRENT_DATE
);
CREATE INDEX idx_poin_pelanggan ON poin_loyalitas (pelanggan_id);

CREATE TABLE pengingat_pelanggan (
    id BIGSERIAL PRIMARY KEY,
    pelanggan_id BIGINT NOT NULL REFERENCES pelanggan (id),
    batas_hari INT NOT NULL CHECK (batas_hari > 0),
    tanggal_kirim TIMESTAMPTZ,
    isi_pesan TEXT NOT NULL DEFAULT '',
    status_kirim BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX idx_pengingat_pelanggan ON pengingat_pelanggan (pelanggan_id);

-- +goose Down
DROP TABLE pengingat_pelanggan;
DROP TABLE poin_loyalitas;
DROP TABLE komisi_pegawai;
DROP TABLE absensi;
DROP TABLE stok_bahan;
DROP TABLE jadwal_antar_jemput;
DROP TABLE item_pakaian;
DROP TABLE nota;
DROP TABLE pembayaran;
DROP TABLE proses_pengerjaan;
DROP TABLE detail_transaksi;
DROP TABLE transaksi;
DROP TABLE mutasi_saldo;
DROP TABLE saldo_pelanggan;
DROP TABLE paket_langganan;
DROP TABLE voucher;
DROP TABLE promo;
DROP TABLE layanan;
DROP TABLE pelanggan;
DROP TABLE sesi_pegawai;
DROP TABLE pegawai;
DROP TABLE cabang;
