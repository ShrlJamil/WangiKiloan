-- Riwayat status transaksi, pesan WhatsApp, lampiran bertipe jelas,
-- perangkat sesi.
-- +goose Up
CREATE TABLE riwayat_status_transaksi (
    id BIGSERIAL PRIMARY KEY,
    transaksi_id BIGINT NOT NULL REFERENCES transaksi(id) ON DELETE CASCADE,
    status_lama TEXT NOT NULL DEFAULT '',
    status_baru TEXT NOT NULL,
    pegawai_id BIGINT REFERENCES pegawai(id),
    catatan TEXT NOT NULL DEFAULT '',
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_riwayat_transaksi ON riwayat_status_transaksi (transaksi_id, dibuat_pada);
INSERT INTO riwayat_status_transaksi (transaksi_id, status_lama, status_baru, catatan, dibuat_pada)
SELECT id, '', status_transaksi, 'status awal saat migrasi riwayat', dibuat_pada FROM transaksi;
CREATE TABLE pesan_whatsapp (
    id BIGSERIAL PRIMARY KEY,
    transaksi_id BIGINT REFERENCES transaksi(id),
    pelanggan_id BIGINT REFERENCES pelanggan(id),
    jenis TEXT NOT NULL DEFAULT 'SIAP_DIAMBIL',
    nomor_tujuan TEXT NOT NULL DEFAULT '',
    isi TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAF' CHECK (status IN ('DRAF','TERKIRIM')),
    pegawai_id BIGINT REFERENCES pegawai(id),
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    terkirim_pada TIMESTAMPTZ
);
CREATE INDEX idx_pesan_transaksi ON pesan_whatsapp (transaksi_id, dibuat_pada DESC);
CREATE TABLE lampiran (
    id BIGSERIAL PRIMARY KEY,
    jenis TEXT NOT NULL CHECK (jenis IN ('BUKTI_BAYAR','GAMBAR_QRIS','LOGO_GERAI','FOTO_ITEM')),
    pembayaran_id BIGINT REFERENCES pembayaran(id),
    item_pakaian_id BIGINT REFERENCES item_pakaian(id),
    nama_berkas TEXT NOT NULL,
    tipe_konten TEXT NOT NULL,
    ukuran_byte BIGINT NOT NULL CHECK (ukuran_byte > 0),
    data_url TEXT NOT NULL,
    pengunggah_id BIGINT REFERENCES pegawai(id),
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((jenis='BUKTI_BAYAR') = (pembayaran_id IS NOT NULL)),
    CHECK ((jenis='FOTO_ITEM') = (item_pakaian_id IS NOT NULL))
);
ALTER TABLE pembayaran ADD COLUMN lampiran_id BIGINT REFERENCES lampiran(id);
ALTER TABLE sesi_pegawai
    ADD COLUMN nama_perangkat TEXT NOT NULL DEFAULT '',
    ADD COLUMN alamat_ip TEXT NOT NULL DEFAULT '',
    ADD COLUMN terakhir_dipakai_pada TIMESTAMPTZ;
-- +goose Down
ALTER TABLE sesi_pegawai DROP COLUMN nama_perangkat, DROP COLUMN alamat_ip,
    DROP COLUMN terakhir_dipakai_pada;
ALTER TABLE pembayaran DROP COLUMN lampiran_id;
DROP TABLE lampiran;
DROP TABLE pesan_whatsapp;
DROP TABLE riwayat_status_transaksi;
