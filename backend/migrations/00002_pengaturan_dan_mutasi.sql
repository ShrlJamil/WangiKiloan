-- Tambahan teknis untuk REST API Bab 7 yang belum tertampung skema dasar:
-- pengaturan gerai (rekening transfer, gambar QRIS, templat WhatsApp,
-- batas hari pengingat, aturan komisi), riwayat mutasi stok, kaitan
-- pengingat ke transaksi, waktu siap diambil, dan penanda cetak ulang nota.

-- +goose Up

CREATE TABLE pengaturan_gerai (
    id INT PRIMARY KEY CHECK (id = 1),
    nama_gerai TEXT NOT NULL DEFAULT 'WangiKiloan',
    nama_bank TEXT NOT NULL DEFAULT '',
    nomor_rekening TEXT NOT NULL DEFAULT '',
    atas_nama_rekening TEXT NOT NULL DEFAULT '',
    gambar_qris TEXT NOT NULL DEFAULT '',
    templat_whatsapp TEXT NOT NULL DEFAULT 'Halo {nama}, cucian Anda dengan nomor nota {nomorNota} sudah siap diambil. Sisa tagihan {sisaTagihan}. Lacak status cucian Anda di {tautanPelacakan}',
    batas_hari_pengingat INT NOT NULL DEFAULT 3 CHECK (batas_hari_pengingat > 0),
    komisi_persen NUMERIC(5, 2) NOT NULL DEFAULT 5 CHECK (komisi_persen >= 0),
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO pengaturan_gerai (id) VALUES (1);

CREATE TABLE mutasi_stok (
    id BIGSERIAL PRIMARY KEY,
    stok_bahan_id BIGINT NOT NULL REFERENCES stok_bahan (id),
    pegawai_id BIGINT REFERENCES pegawai (id),
    jenis TEXT NOT NULL CHECK (jenis IN ('MASUK', 'KELUAR')),
    jumlah NUMERIC(12, 2) NOT NULL CHECK (jumlah > 0),
    keterangan TEXT NOT NULL DEFAULT '',
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_mutasi_stok_bahan ON mutasi_stok (stok_bahan_id);

ALTER TABLE pengingat_pelanggan
    ADD COLUMN transaksi_id BIGINT REFERENCES transaksi (id);
CREATE INDEX idx_pengingat_transaksi ON pengingat_pelanggan (transaksi_id);

ALTER TABLE transaksi ADD COLUMN waktu_siap_diambil TIMESTAMPTZ;

ALTER TABLE nota ADD COLUMN jumlah_cetak INT NOT NULL DEFAULT 0 CHECK (jumlah_cetak >= 0);

-- +goose Down
ALTER TABLE nota DROP COLUMN jumlah_cetak;
ALTER TABLE transaksi DROP COLUMN waktu_siap_diambil;
DROP INDEX idx_pengingat_transaksi;
ALTER TABLE pengingat_pelanggan DROP COLUMN transaksi_id;
DROP TABLE mutasi_stok;
DROP TABLE pengaturan_gerai;
