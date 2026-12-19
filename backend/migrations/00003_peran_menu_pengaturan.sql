-- Peran terpisah banyak ke banyak (meniru Sedigi), menu dari tabel,
-- peran_menu CRUD owner first, pengaturan kunci-nilai, log audit.
-- +goose Up
CREATE TABLE peran (
    kode TEXT PRIMARY KEY,
    nama TEXT NOT NULL,
    deskripsi TEXT NOT NULL DEFAULT '',
    urutan INT NOT NULL DEFAULT 0
);
INSERT INTO peran (kode, nama, deskripsi, urutan) VALUES
 ('PEMILIK','Pemilik','Semua menu, checklist peran menu hanya di owner',1),
 ('ADMIN_CABANG','Admin Cabang','Mengelola cabang sendiri',2),
 ('KASIR','Kasir','Operasional transaksi dan pembayaran',3);
CREATE TABLE peran_pegawai (
    pegawai_id BIGINT NOT NULL REFERENCES pegawai(id) ON DELETE CASCADE,
    peran_kode TEXT NOT NULL REFERENCES peran(kode),
    PRIMARY KEY (pegawai_id, peran_kode)
);
-- Kurir lama bukan peran login: baris pegawai tetap, tanpa peran_pegawai.
INSERT INTO peran_pegawai (pegawai_id, peran_kode)
SELECT id, peran FROM pegawai WHERE peran IN ('PEMILIK','KASIR');
ALTER TABLE pegawai DROP COLUMN peran;

CREATE TABLE menu (
    kode TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    ikon TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL,
    urutan INT NOT NULL DEFAULT 0,
    kode_fitur TEXT,
    induk_kode TEXT REFERENCES menu(kode),
    aktif BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE peran_menu (
    peran_kode TEXT NOT NULL REFERENCES peran(kode) ON DELETE CASCADE,
    menu_kode TEXT NOT NULL REFERENCES menu(kode) ON DELETE CASCADE,
    bisa_buat BOOLEAN NOT NULL DEFAULT false,
    bisa_baca BOOLEAN NOT NULL DEFAULT false,
    bisa_ubah BOOLEAN NOT NULL DEFAULT false,
    bisa_hapus BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (peran_kode, menu_kode)
);
CREATE TABLE pengaturan (
    kunci TEXT PRIMARY KEY,
    nilai JSONB NOT NULL,
    diperbarui_oleh BIGINT REFERENCES pegawai(id),
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO pengaturan (kunci, nilai)
SELECT 'gerai.nama', to_jsonb(nama_gerai) FROM pengaturan_gerai WHERE id=1
UNION ALL SELECT 'transfer.namaBank', to_jsonb(nama_bank) FROM pengaturan_gerai WHERE id=1
UNION ALL SELECT 'transfer.nomorRekening', to_jsonb(nomor_rekening) FROM pengaturan_gerai WHERE id=1
UNION ALL SELECT 'transfer.atasNamaRekening', to_jsonb(atas_nama_rekening) FROM pengaturan_gerai WHERE id=1
UNION ALL SELECT 'qris.gambar', to_jsonb(gambar_qris) FROM pengaturan_gerai WHERE id=1
UNION ALL SELECT 'whatsapp.templatSiapDiambil', to_jsonb(templat_whatsapp) FROM pengaturan_gerai WHERE id=1
UNION ALL SELECT 'pengingat.batasHari', to_jsonb(batas_hari_pengingat) FROM pengaturan_gerai WHERE id=1
UNION ALL SELECT 'komisi.persen', to_jsonb(komisi_persen) FROM pengaturan_gerai WHERE id=1;
DROP TABLE pengaturan_gerai;
CREATE TABLE log_audit (
    id BIGSERIAL PRIMARY KEY,
    pegawai_id BIGINT REFERENCES pegawai(id),
    aksi TEXT NOT NULL,
    entitas TEXT NOT NULL,
    entitas_id TEXT NOT NULL DEFAULT '',
    sebelum JSONB,
    sesudah JSONB,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_log_audit_waktu ON log_audit (dibuat_pada DESC);
-- +goose Down
DROP TABLE log_audit;
CREATE TABLE pengaturan_gerai (
    id INT PRIMARY KEY CHECK (id = 1),
    nama_gerai TEXT NOT NULL DEFAULT 'WangiKiloan',
    nama_bank TEXT NOT NULL DEFAULT '',
    nomor_rekening TEXT NOT NULL DEFAULT '',
    atas_nama_rekening TEXT NOT NULL DEFAULT '',
    gambar_qris TEXT NOT NULL DEFAULT '',
    templat_whatsapp TEXT NOT NULL DEFAULT '',
    batas_hari_pengingat INT NOT NULL DEFAULT 3,
    komisi_persen NUMERIC(5,2) NOT NULL DEFAULT 5,
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO pengaturan_gerai (id) VALUES (1);
DROP TABLE pengaturan;
DROP TABLE peran_menu;
DROP TABLE menu;
ALTER TABLE pegawai ADD COLUMN peran TEXT NOT NULL DEFAULT 'KASIR'
    CHECK (peran IN ('PEMILIK','KASIR','KURIR'));
UPDATE pegawai p SET peran = COALESCE((SELECT peran_kode FROM peran_pegawai pp
    WHERE pp.pegawai_id=p.id ORDER BY peran_kode LIMIT 1),'KURIR');
DROP TABLE peran_pegawai;
DROP TABLE peran;
