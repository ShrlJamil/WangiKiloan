-- +goose Up
CREATE TABLE pegawai (
    id BIGSERIAL PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    nama TEXT NOT NULL,
    peran TEXT NOT NULL,
    kata_sandi_hash TEXT NOT NULL,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pelanggan (
    id BIGSERIAL PRIMARY KEY,
    nama TEXT NOT NULL,
    nomor_telepon TEXT NOT NULL UNIQUE,
    alamat TEXT NOT NULL DEFAULT '',
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE layanan (
    id BIGSERIAL PRIMARY KEY,
    kode TEXT NOT NULL UNIQUE,
    nama TEXT NOT NULL,
    satuan TEXT NOT NULL,
    harga BIGINT NOT NULL,
    durasi_jam INT NOT NULL,
    aktif BOOLEAN NOT NULL DEFAULT true
);

-- +goose Down
DROP TABLE layanan;
DROP TABLE pelanggan;
DROP TABLE pegawai;
