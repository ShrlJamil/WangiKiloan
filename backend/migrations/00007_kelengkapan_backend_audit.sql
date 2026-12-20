-- Kelengkapan backend hasil audit desain: penanda cabang pusat eksplisit,
-- catatan koreksi absensi, status aktif voucher, dan pencatatan pembayaran
-- top up langganan. Semua aditif, data lama tetap berlaku.

-- +goose Up
ALTER TABLE cabang ADD COLUMN pusat BOOLEAN NOT NULL DEFAULT false;
UPDATE cabang SET pusat=true WHERE id=(SELECT id FROM cabang ORDER BY (kode_cabang='PUSAT') DESC, id LIMIT 1);
CREATE UNIQUE INDEX idx_cabang_satu_pusat ON cabang (pusat) WHERE pusat;

ALTER TABLE absensi ADD COLUMN catatan TEXT NOT NULL DEFAULT '';
ALTER TABLE voucher ADD COLUMN aktif BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE mutasi_saldo
    ADD COLUMN metode_pembayaran TEXT NOT NULL DEFAULT '',
    ADD COLUMN jumlah_bayar BIGINT NOT NULL DEFAULT 0 CHECK (jumlah_bayar >= 0),
    ADD COLUMN pegawai_id BIGINT REFERENCES pegawai(id);

CREATE INDEX idx_pembayaran_tanggal_metode ON pembayaran (tanggal_bayar, metode);
CREATE INDEX idx_pesan_jenis_status ON pesan_whatsapp (jenis, status, dibuat_pada DESC);
CREATE INDEX idx_mutasi_stok_dibuat ON mutasi_stok (dibuat_pada DESC);

-- +goose Down
DROP INDEX idx_mutasi_stok_dibuat;
DROP INDEX idx_pesan_jenis_status;
DROP INDEX idx_pembayaran_tanggal_metode;
ALTER TABLE mutasi_saldo DROP COLUMN pegawai_id, DROP COLUMN jumlah_bayar, DROP COLUMN metode_pembayaran;
ALTER TABLE voucher DROP COLUMN aktif;
ALTER TABLE absensi DROP COLUMN catatan;
DROP INDEX idx_cabang_satu_pusat;
ALTER TABLE cabang DROP COLUMN pusat;
