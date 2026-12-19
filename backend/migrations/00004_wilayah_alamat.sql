-- Wilayah Kemendagri swa-rujuk, alamat pelanggan, alamat cabang terstruktur,
-- snapshot asal dan tujuan jadwal antar jemput.
-- +goose Up
CREATE TABLE wilayah (
    kode TEXT PRIMARY KEY,
    nama TEXT NOT NULL,
    tingkat TEXT NOT NULL CHECK (tingkat IN ('PROVINSI','KABUPATEN_KOTA','KECAMATAN','DESA_KELURAHAN')),
    kode_induk TEXT REFERENCES wilayah(kode)
);
CREATE INDEX idx_wilayah_induk ON wilayah (kode_induk);
CREATE INDEX idx_wilayah_nama ON wilayah (lower(nama));
ALTER TABLE cabang
    ADD COLUMN desa_kode TEXT REFERENCES wilayah(kode),
    ADD COLUMN kampung TEXT NOT NULL DEFAULT '',
    ADD COLUMN rt TEXT NOT NULL DEFAULT '',
    ADD COLUMN rw TEXT NOT NULL DEFAULT '',
    ADD COLUMN patokan TEXT NOT NULL DEFAULT '',
    ADD COLUMN kode_pos TEXT NOT NULL DEFAULT '',
    ADD COLUMN tautan_peta TEXT NOT NULL DEFAULT '';
CREATE TABLE alamat_pelanggan (
    id BIGSERIAL PRIMARY KEY,
    pelanggan_id BIGINT NOT NULL REFERENCES pelanggan(id) ON DELETE CASCADE,
    label TEXT NOT NULL DEFAULT 'Rumah',
    jalan TEXT NOT NULL DEFAULT '',
    kampung TEXT NOT NULL DEFAULT '',
    rt TEXT NOT NULL DEFAULT '',
    rw TEXT NOT NULL DEFAULT '',
    patokan TEXT NOT NULL DEFAULT '',
    kode_pos TEXT NOT NULL DEFAULT '',
    desa_kode TEXT REFERENCES wilayah(kode),
    luar_wilayah BOOLEAN NOT NULL DEFAULT false,
    tautan_peta TEXT NOT NULL DEFAULT '',
    utama BOOLEAN NOT NULL DEFAULT false,
    aktif BOOLEAN NOT NULL DEFAULT true,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now(),
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_alamat_pelanggan ON alamat_pelanggan (pelanggan_id);
CREATE UNIQUE INDEX idx_alamat_utama ON alamat_pelanggan (pelanggan_id) WHERE utama AND aktif;
ALTER TABLE jadwal_antar_jemput
    ADD COLUMN alamat_pelanggan_id BIGINT REFERENCES alamat_pelanggan(id),
    ADD COLUMN alamat_asal TEXT NOT NULL DEFAULT '',
    ADD COLUMN desa_asal_kode TEXT,
    ADD COLUMN alamat_tujuan TEXT NOT NULL DEFAULT '',
    ADD COLUMN desa_tujuan_kode TEXT;
-- +goose Down
ALTER TABLE jadwal_antar_jemput DROP COLUMN alamat_pelanggan_id,
    DROP COLUMN alamat_asal, DROP COLUMN desa_asal_kode,
    DROP COLUMN alamat_tujuan, DROP COLUMN desa_tujuan_kode;
DROP TABLE alamat_pelanggan;
ALTER TABLE cabang DROP COLUMN desa_kode, DROP COLUMN kampung, DROP COLUMN rt,
    DROP COLUMN rw, DROP COLUMN patokan, DROP COLUMN kode_pos, DROP COLUMN tautan_peta;
DROP TABLE wilayah;
